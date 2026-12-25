const links = [
  [0,1,2,3,7], [0,4,5,6,8], [9,10], [11,12,24,23,11],
  [11,13,15,17,19,15,21], [12,14,16,18,20,16,22],
  [23,25,27,29,31,27], [24,26,28,30,32,28],
]
const models = { pose: 'pose_landmarker_lite.task', face: 'face_landmarker.task' }

function cameraError(error) {
  const messages = {
    NotAllowedError: 'Webcam chưa được cấp quyền. Cho phép camera trong cài đặt trang rồi thử lại.',
    NotFoundError: 'Không tìm thấy webcam. Hãy kết nối camera rồi thử lại.',
    NotReadableError: 'Không thể mở webcam. Hãy đóng ứng dụng khác đang dùng camera.',
    OverconstrainedError: 'Webcam không hỗ trợ cấu hình video này.',
  }
  return messages[error.name] || 'Không thể mở webcam. Kiểm tra camera và quyền truy cập.'
}

function drawOverlay(canvas, points, face) {
  const ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height
  ctx.clearRect(0, 0, w, h)
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.strokeStyle = '#31fdeb'
  ctx.fillStyle = '#f3fffa'
  ctx.lineWidth = w / 155
  const visible = p => p && p.visibility > .45
  if (points) {
    ctx.beginPath()
    for (const chain of links) {
      for (let j = 1; j < chain.length; j++) {
        const a = points[chain[j-1]], b = points[chain[j]]
        if (!visible(a) || !visible(b)) continue
        ctx.moveTo(a.x * w, a.y * h)
        ctx.lineTo(b.x * w, b.y * h)
      }
    }
    ctx.stroke()
    for (const [index, p] of points.entries()) {
      if (!visible(p) || (face && index < 11)) continue
      ctx.beginPath()
      ctx.arc(p.x * w, p.y * h, w / (index < 11 ? 330 : 155), 0, 2 * Math.PI)
      ctx.fill()
    }
  }
  if (face) {
    ctx.beginPath()
    ctx.lineWidth = w / 300
    for (const chain of face) {
      ctx.moveTo(chain[0][0] * w, chain[0][1] * h)
      for (const [x, y] of chain.slice(1)) ctx.lineTo(x * w, y * h)
    }
    ctx.stroke()
  }
}

// Crop around the nose so that the face graph also works in a full-body shot.
function faceCrop(landmarks, width, height) {
  const nose = landmarks?.[0], ears = landmarks && [landmarks[7], landmarks[8]]
  if (!nose || nose.visibility < .45) return [0, 0, width, height]
  const extent = Math.max(130, Math.abs(ears[0].x - ears[1].x) * width * 3.35, .19 * height)
  const side = Math.round(Math.min(extent, width, height))
  const x = Math.round(Math.max(0, Math.min(width - side, nose.x * width - side * .5)))
  const y = Math.round(Math.max(0, Math.min(height - side, nose.y * height - side * .56)))
  return [x, y, side, side]
}

export class PoseTracker {
  constructor(video, canvas, callbacks) {
    this.video = video
    this.canvas = canvas
    this.callbacks = callbacks
    this.workers = {}
    this.session = 0
    this.lastVideoTime = -1
  }

  async start() {
    this.stop()
    const token = this.session
    if (!navigator.mediaDevices?.getUserMedia || !isSecureContext) {
      this.callbacks.error('Webcam cần localhost hoặc HTTPS và trình duyệt hỗ trợ camera.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 60, max: 60 } },
        audio: false,
      })
      if (token !== this.session) {
        stream.getTracks().forEach(t => t.stop())
        return
      }
      this.video.srcObject = stream
      stream.getVideoTracks()[0].onended = () => {
        if (token === this.session) this.callbacks.error('Webcam đã ngắt kết nối.')
      }
      await this.video.play()
      if (token !== this.session) return
      this.callbacks.cameraReady()
      this.createWorker('pose', token, 'GPU')
      this.createWorker('face', token, 'CPU')
      this.schedule(token)
    } catch (error) {
      if (token === this.session) this.callbacks.error(cameraError(error))
    }
  }

  createWorker(kind, token, delegate) {
    const worker = new Worker(new URL('./vision.worker.js', import.meta.url), { type: 'module' })
    const state = this.workers[kind] = { worker, busy: true, last: -Infinity, misses: 0 }
    const fail = info => {
      if (token !== this.session || this.workers[kind] !== state) return
      clearTimeout(state.timeout)
      worker.terminate()
      delete this.workers[kind]
      if (delegate === 'GPU') return this.createWorker(kind, token, 'CPU')
      const faceOnly = kind === 'face'
      const message = faceOnly ? 'Không thể theo dõi chi tiết khuôn mặt. Vẫn dùng các điểm đầu của Pose.' : 'Không thể chạy MediaPipe. Kiểm tra WebGL 2 và tệp mô hình cục bộ.'
      this.callbacks.error(message, faceOnly, info)
    }
    state.timeout = setTimeout(() => fail('MediaPipe initialization timed out'), 18000)
    worker.onerror = event => { event.preventDefault(); fail(event.message) }
    worker.onmessage = ({ data }) => {
      if (token !== this.session || this.workers[kind] !== state) return
      clearTimeout(state.timeout)
      if (data.error) return fail(data.error)
      state.busy = false
      if (data.ready) return
      if (kind === 'pose') {
        this.landmarks = data.landmarks
        this.callbacks.pose(data, this.canvas.width / this.canvas.height)
      } else {
        this.face = data.lines
        state.misses = data.lines ? 0 : state.misses + 1
        this.callbacks.face(data)
      }
      drawOverlay(this.canvas, this.landmarks, this.face)
    }
    worker.postMessage({ kind, delegate, model: new URL(import.meta.env.BASE_URL + 'models/' + models[kind], document.baseURI).href })
  }

  schedule(token) {
    const callback = () => {
      if (token !== this.session) return
      this.schedule(token)
      const { video, canvas } = this
      if (video.readyState < 2 || document.hidden || video.currentTime === this.lastVideoTime) return
      this.lastVideoTime = video.currentTime
      const w = video.videoWidth, h = video.videoHeight
      if (w !== canvas.width || h !== canvas.height) {
        canvas.width = w
        canvas.height = h
      }
      const now = performance.now()
      // Drop frames instead of building up a latency queue behind a busy graph.
      for (const [kind, state] of Object.entries(this.workers)) {
        const period = kind === 'pose' ? 13 : state.misses > 8 ? 115 : 40
        if (state.busy || now - state.last < period) continue
        state.busy = true
        state.last = now
        this.sendFrame(kind, state, token, now, w, h)
      }
    }
    if (this.video.requestVideoFrameCallback) this.frameId = this.video.requestVideoFrameCallback(callback)
    else this.raf = requestAnimationFrame(callback)
  }

  async sendFrame(kind, state, token, time, width, height) {
    try {
      const [x, y, w, h] = kind === 'face' ? faceCrop(this.landmarks, width, height) : [0, 0, width, height]
      const frame = kind === 'pose' && typeof VideoFrame !== 'undefined'
        ? new VideoFrame(this.video, { timestamp: Math.round(time * 1000) })
        : await createImageBitmap(this.video, x, y, w, h)
      if (token !== this.session || this.workers[kind] !== state) return frame.close()
      const crop = { x: x / width, y: y / height, w: w / width, h: h / height }
      state.worker.postMessage({ frame, time, crop }, [frame])
    } catch {
      if (token === this.session) this.callbacks.error('Không thể đọc khung hình. Hãy khởi động lại webcam.')
    }
  }

  stop() {
    this.session++
    for (const state of Object.values(this.workers)) {
      clearTimeout(state.timeout)
      state.worker.terminate()
    }
    this.workers = {}
    this.landmarks = this.face = null
    this.lastVideoTime = -1
    if (this.frameId != null && this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this.frameId)
    if (this.raf != null) cancelAnimationFrame(this.raf)
    for (const t of this.video.srcObject?.getTracks() ?? []) { t.onended = null; t.stop() }
    this.video.srcObject = null
    drawOverlay(this.canvas)
  }
}
