import { Calibration } from './calibration.js'
import { $, notice, togglePanel } from './hud.js'
import { PoseTracker } from './poseTracker.js'
import { Retargeter } from './retargeter.js'
import { applyMeasurements } from './rig.js'

const cm = m => Math.round(m * 100) + ' cm'
const compact = () => matchMedia('(max-width: 810px), (max-height: 555px)').matches

export class LiveSync {
  constructor(controller) {
    this.controller = controller
    this.profile = null
    this.tracker = new PoseTracker($('video'), $('landmarks'), {
      cameraReady: () => {
        $('preview-toggle').hidden = true
        $('tracking').hidden = false
        $('pose-state').textContent = 'Đang khởi tạo…'
      },
      pose: (frame, aspect) => this.onPose(frame, aspect),
      face: frame => {
        this.retargeter.face(frame)
        // Face detection can start before the body worker has finished loading.
        if (frame.matrix && performance.now() - this.retargeter.lastSeen > 270) {
          $('pose-state').textContent = 'Khuôn mặt'
        }
      },
      error: (message, faceOnly, info) => {
        if (info) console.warn('MediaPipe', info)
        if (!faceOnly) this.setMode(false)
        notice(message, true)
      },
    })
    $('keyboard-mode').onclick = () => this.setMode(false)
    $('live-mode').onclick = $('webcam-switch').onclick = $('preview-toggle').onclick = () => this.setMode(!controller.live)
    $('smoothing').oninput = event => {
      this.retargeter.smoothing = event.target.valueAsNumber / 100
      const value = event.target.value + '%'
      $('smooth-value').textContent = value
      $('smoothing').style.setProperty('--amount', value)
    }
    $('calibrate').onclick = () => {
      controller.release()
      $('calibration-dialog').showModal()
    }
    $('calibration-form').onsubmit = event => {
      event.preventDefault()
      $('calibration-dialog').close()
      this.setMode(true)
      if (!controller.live) return
      this.calibration = new Calibration($('height').valueAsNumber / 100)
      $('toast').hidden = true
      $('calibrate').disabled = true
      $('countdown').hidden = false
      this.showGuide(0, 'Đứng vào khung hình, dang tay ngang vai')
      if (compact()) togglePanel(document.querySelector('#webcam .panel-title'), false)
    }
    $('cancel').onclick = () => this.cancel()
    $('clear-calibration').onclick = () => { this.cancel(); this.apply(null) }
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.calibration && !document.querySelector('dialog[open]')) this.cancel()
    })
    window.addEventListener('pagehide', () => this.setMode(false))
  }

  setAvatar(avatar) {
    this.cancel()
    this.retargeter?.stop()
    avatar.animator.stop()
    avatar.animator.play('Idle')
    avatar.animator.mixer.update(0)
    this.retargeter = new Retargeter(avatar, this.profile)
    this.retargeter.smoothing = $('smoothing').valueAsNumber / 100
    if (this.profile || avatar.rig.calibrated) this.apply(this.profile)
  }

  setMode(live) {
    if (this.controller.live === live) return
    this.cancel()
    this.retargeter.stop(this.profile)
    this.controller.setLive(live)
    $('app').classList.toggle('live', live)
    $('keyboard-mode').setAttribute('aria-pressed', !live)
    $('live-mode').setAttribute('aria-pressed', live)
    $('webcam-switch').setAttribute('aria-checked', live)
    $('preview-toggle').hidden = false
    $('preview-toggle').setAttribute('aria-label', live ? 'Hủy mở webcam' : 'Bật webcam')
    $('preview-message').textContent = live ? 'Đang mở webcam…' : 'Webcam đang tắt'
    $('tracking').hidden = true
    $('latency').textContent = ''
    this.latency = this.lastReadout = 0
    if (live) {
      if (!compact()) togglePanel(document.querySelector('#webcam .panel-title'), true)
      this.tracker.start()
    } else this.tracker.stop()
  }

  onPose(frame, aspect) {
    const found = this.retargeter.pose(frame, aspect)
    const now = performance.now()
    const ms = now - frame.time
    this.latency = this.latency ? this.latency * .75 + ms * .25 : ms
    if (now - this.lastReadout > 220) {
      this.lastReadout = now
      $('latency').textContent = Math.round(this.latency) + ' ms'
      const face = now - this.retargeter.faceSeen < 270
      $('pose-state').textContent = found ? (face ? 'Cơ thể + Mặt' : 'Đã bắt dáng') : face ? 'Khuôn mặt' : 'Tìm tư thế…'
    }
    if (!this.calibration) return
    const { elapsed, guide, profile } = this.calibration.add(frame, aspect)
    if (!profile) return this.showGuide(elapsed, guide)
    this.cancel()
    this.apply(profile)
    notice('Đã hiệu chuẩn 1:1 · ' + (profile.estimated ? 'Cao khoảng ' : 'Cao ') + cm(profile.height) + ' · Sải tay ' + cm(profile.span))
  }

  showGuide(elapsed, text) {
    $('time-left').textContent = Math.max(1, Math.ceil(3 - elapsed / 1000))
    $('guide').textContent = text
    $('countdown').querySelector('progress').value = elapsed
  }

  cancel() {
    this.calibration = null
    $('countdown').hidden = true
    $('calibrate').disabled = false
  }

  apply(profile) {
    this.profile = profile
    applyMeasurements(this.retargeter.rig, profile)
    this.retargeter.reference = profile
    this.controller.resetView()
    $('measurements').hidden = !profile
    if (profile) {
      const info = (profile.estimated ? 'Cao ≈ ' : 'Cao ') + cm(profile.height) + ' · Vai ' + cm(profile.shoulder) + '\nSải tay ' + cm(profile.span)
      $('measurements').querySelector('span').textContent = info
    }
  }
}
