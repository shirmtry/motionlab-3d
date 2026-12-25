const median = samples => {
  const sorted = [...samples].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return (sorted[middle] + sorted[(sorted.length - 1) >> 1]) / 2
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const midpoint = (a, b) => ({ x: (a.x+b.x)/2, y: (a.y+b.y)/2, z: (a.z+b.z)/2 })
const required = [0, 11,12, 13,14, 15,16, 23,24, 25,26, 27,28]

function measure(landmarks, world, aspect) {
  if (!landmarks || !world || required.some(i => {
    const p = landmarks[i]
    return !p || p.visibility < .65 || p.x < .012 || p.x > .988 || p.y < .025 || p.y > .965
  })) return { guide: 'Lùi lại để thấy rõ cả tay và chân' }

  const flat = landmarks.map(p => ({ x: p.x * aspect, y: p.y, z: 0 }))
  const shoulders = midpoint(flat[11], flat[12])
  const hips = midpoint(flat[23], flat[24])
  const ankle = midpoint(flat[27], flat[28])
  const trunk = hips.y - shoulders.y
  const width = distance(flat[11], flat[12])
  if (trunk < .08 || Math.abs(shoulders.x - hips.x) > trunk * .26 ||
      Math.abs(world[11].z - world[12].z) > distance(world[11], world[12]) * .42 ||
      Math.abs(flat[11].y - flat[12].y) > width * .17) return { guide: 'Đứng thẳng, hai vai hướng về camera' }
  for (const s of [0, 1]) {
    const [a, b, c] = [flat[11+s], flat[13+s], flat[15+s]]
    const reach = distance(a, c)
    if (reach < width * .92 || reach < (distance(a,b) + distance(b,c)) * .96 ||
        Math.abs(a.y - b.y) > trunk * .19 || Math.abs(a.y - c.y) > trunk * .26 ||
        (a.x - shoulders.x) * (c.x - a.x) < 0) return { guide: 'Dang thẳng hai tay ngang vai' }
    const [hip, knee, foot] = [flat[23+s], flat[25+s], flat[27+s]]
    if (foot.y - hip.y < trunk * .96 || Math.abs(foot.x - hip.x) > trunk * .59 ||
        distance(hip, foot) < (distance(hip, knee) + distance(knee, foot)) * .97) return { guide: 'Duỗi thẳng hai chân, đứng cân bằng' }
  }
  // A monocular camera only observes ratios. Use a supplied height as an
  // absolute reference, or fall back to MediaPipe's approximate metric scale.
  const paired = (p, a, b) => (distance(p[a], p[b]) + distance(p[a+1], p[b+1])) * .5
  const top = midpoint(world[11], world[12]), pelvis = midpoint(world[23], world[24])
  const estimated = (distance(top, world[0]) + distance(top, pelvis) + paired(world, 23, 25) + paired(world, 25, 27)) / .88
  const projected = (ankle.y - flat[0].y) / .88
  const ratio = (a, b) => .75 * paired(flat, a, b) / projected + .25 * paired(world, a, b) / estimated
  const sample = {
    estimated, shoulder: .75 * width / projected + .25 * distance(world[11], world[12]) / estimated,
    upperArm: ratio(11, 13), forearm: ratio(13, 15), thigh: ratio(23, 25), shin: ratio(25, 27),
    span: (distance(flat[15], flat[16]) + 2 * clamp(paired(flat, 15, 19), projected * .06, projected * .12)) / projected,
    hipX: (landmarks[23].x + landmarks[24].x) * .5, projected,
    floorY: Math.max(landmarks[27].y, landmarks[28].y),
    // A faceless mannequin or a difficult silhouette can be labelled as
    // back-facing. The reference is explicitly a front-facing T-pose.
    side: Math.sign(flat[11].x - flat[12].x),
    tilt: Math.atan2(world[11].z - world[12].z, Math.abs(world[11].x - world[12].x)),
    lean: (top.z - pelvis.z) / Math.max(.1, distance(top, pelvis)),
  }
  if (!Object.values(sample).every(Number.isFinite)) return { guide: 'Giữ nguyên tư thế trong khung hình' }
  return { sample }
}

export class Calibration {
  constructor(height) {
    this.height = height
    this.reset()
  }

  reset() {
    this.samples = []
    this.last = null
    this.paused = false
    this.elapsed = 0
  }

  add(frame, aspect) {
    const { time, landmarks, world } = frame
    const { sample, guide } = measure(landmarks, world, aspect)
    if (this.last != null && time - this.last > (this.paused || !sample ? 240 : 450)) this.reset()
    // Ignore short confidence dips, without counting them towards the three
    // seconds. A real change of pose or a suspended camera restarts the hold.
    if (!sample) {
      this.paused = true
      return { elapsed: this.elapsed, guide: this.elapsed ? 'Giữ tư thế chữ T' : guide }
    }
    if (!this.paused && this.last != null) this.elapsed += Math.max(0, time - this.last)
    this.paused = false
    this.last = time
    this.samples.push(sample)
    const elapsed = this.elapsed
    if (elapsed < 3000 || this.samples.length < 8) return { elapsed, guide: 'Giữ tư thế chữ T' }
    const get = key => median(this.samples.map(s => s[key]))
    const height = this.height || clamp(get('estimated'), .7, 2.5)
    const profile = {
      height, estimated: !this.height, hipX: get('hipX'), floorY: get('floorY'), projected: get('projected'),
      side: get('side'), tilt: get('tilt'), lean: get('lean'),
    }
    for (const key of ['shoulder', 'upperArm', 'forearm', 'thigh', 'shin', 'span']) profile[key] = height * get(key)
    return { elapsed, profile }
  }
}
