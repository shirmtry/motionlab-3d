import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1)
const ID = new Quaternion()
const { clamp, smoothstep } = MathUtils
const midpoint = (a, b) => a.clone().lerp(b, .5)
const vector = (a, b) => b.clone().sub(a).normalize()
const valid = v => v.lengthSq() > 1e-7 && Number.isFinite(v.lengthSq())
const mirror = p => new Vector3(-p.x, -p.y, -p.z)
const axes = new Matrix4()
const flipSide = i => i === 0 ? 0 : i <= 6 ? (i <= 3 ? i + 3 : i - 3) : (i % 2 ? i + 1 : i - 1)

function basis(left, up, fallback) {
  const x = left.clone().normalize()
  const z = new Vector3().crossVectors(x, up).normalize()
  if (!valid(x) || !valid(z)) return fallback.clone()
  const y = new Vector3().crossVectors(z, x)
  return new Quaternion().setFromRotationMatrix(axes.makeBasis(x, y, z)).normalize()
}

function limitSwing(from, to, maxAngle) {
  const q = new Quaternion().setFromUnitVectors(from, to)
  const angle = q.angleTo(ID)
  if (angle > maxAngle) q.slerp(ID, 1 - maxAngle / angle)
  return q
}

function faceRotation(matrix) {
  const m = new Matrix4().fromArray(matrix)
  const q = new Quaternion().setFromRotationMatrix(m.extractRotation(m)).normalize()
  // Face Landmarker already uses +Y up and +Z towards the viewer. S R S,
  // with S = diag(-1,1,1), mirrors the rotation without reflecting the mesh.
  return new Quaternion(q.x, -q.y, -q.z, q.w)
}

export class Retargeter {
  constructor(avatar, profile) {
    this.avatar = avatar
    this.rig = avatar.rig
    this.idle = new Map()
    this.targets = new Map()
    this.twists = new Map()
    this.seen = new Map()
    this.smoothing = .4
    this.position = new Vector3()
    this.foot = new Vector3()
    this.origin = new Vector3()
    for (const [key, bone] of Object.entries(this.rig.bones)) this.idle.set(key, bone.quaternion.clone())
    this.stop(profile)
  }

  stop(profile = null) {
    this.active = false
    this.lastSeen = this.faceSeen = -Infinity
    this.faceQ = null
    this.reference = profile
    this.targets.clear()
    this.twists.clear()
    this.seen.clear()
    this.position.set(0, 0, 0)
    this.rig.root.position.set(0, 0, 0)
    for (const [name, q] of this.idle) this.rig.bones[name].quaternion.copy(q)
    if (this.blend) for (const key in this.blend) this.blend[key] = 0
    this.blend ??= {}
    this.expression = {}
    this.avatar.appearance.expression(this.blend)
  }

  // D is a rotation from bind space into the measured pose. Convert D * bindWorld
  // into the actual parent's coordinate frame, including non-identity bind axes.
  target(name, delta, parentDelta = ID) {
    const bind = this.rig.rest[name]
    if (!bind) return
    const parent = parentDelta.clone().multiply(bind.parent)
    const q = parent.invert().multiply(delta).multiply(bind.world).normalize()
    if (Number.isFinite(q.w)) {
      this.targets.set(name, q)
      this.seen.set(name, Math.max(this.lastSeen, this.faceSeen))
    }
  }

  bindDirection(from, to) {
    const rest = this.rig.rest
    return vector(rest[from].point, rest[to].point)
  }

  // Assign the upper segment's twist from the measured bend plane. Its normal
  // becomes unreliable near full extension, so fade it out there. The forearm
  // or shin then only needs to swing from the already posed parent frame.
  chain(first, second, end, a, b, c, parent, isLeg, sign) {
    const upper = vector(a, b), lower = vector(b, c)
    if (!valid(upper) || !valid(lower)) return null
    const base = this.bindDirection(first, second).applyQuaternion(parent)
    const proximal = new Quaternion().setFromUnitVectors(base, upper).multiply(parent)
    const hinge = (isLeg ? X.clone() : Y.clone().multiplyScalar(-sign)).applyQuaternion(proximal)
    hinge.projectOnPlane(upper).normalize()
    const normal = new Vector3().crossVectors(upper, lower)
    const bend = Math.acos(clamp(upper.dot(lower), -1, 1))
    if (valid(normal) && valid(hinge)) {
      normal.normalize()
      const previous = this.twists.get(first) || 0
      let turn = Math.atan2(upper.dot(hinge.clone().cross(normal)), hinge.dot(normal))
      turn += Math.round((previous - turn) / (Math.PI * 2)) * Math.PI * 2
      const maxTurn = isLeg ? 1.42 : 2.67
      turn = clamp(turn, -maxTurn, maxTurn) * smoothstep(bend, .13, .65)
      this.twists.set(first, turn)
      proximal.premultiply(new Quaternion().setFromAxisAngle(upper, turn))
      if (isLeg && normal.dot(hinge) < -.24) {
        // Reject a rear-facing knee from an ambiguous depth sample.
        lower.copy(upper).applyAxisAngle(hinge, Math.min(bend, .24))
      }
    }
    if (bend > 2.73 && valid(normal)) lower.copy(upper).applyAxisAngle(normal.normalize(), 2.73)
    const inherited = this.bindDirection(second, end).applyQuaternion(proximal)
    const distal = new Quaternion().setFromUnitVectors(inherited, lower).multiply(proximal)
    this.target(first, proximal, parent)
    this.target(second, distal, proximal)
    return distal
  }

  face(frame) {
    if (frame.matrix?.length !== 16 || !frame.matrix.every(Number.isFinite)) return
    this.faceSeen = performance.now()
    this.faceQ = faceRotation(frame.matrix)
    for (const [name, score] of Object.entries(frame.blend)) {
      const mirrored = name.replace(/Left$|Right$/, side => side === 'Left' ? 'Right' : 'Left')
      this.expression[mirrored] = score
    }
    if (this.faceSeen - this.lastSeen > 400) {
      this.targets.clear()
      this.chest = ID
      this.position.set(0, 0, 0)
    }
    this.head(this.faceQ, this.chest || ID)
    this.active = true
  }

  head(measured, chest) {
    const relative = chest.clone().invert().multiply(measured)
    const e = new Euler().setFromQuaternion(relative, 'YXZ')
    e.set(clamp(e.x, -1.1, 1.24), clamp(e.y, -1.58, 1.58), clamp(e.z, -1.06, 1.06), 'YXZ')
    const head = chest.clone().multiply(new Quaternion().setFromEuler(e))
    const neck = chest.clone().slerp(head, .38)
    this.target('Neck', neck, chest)
    this.target('Head', head, neck)
  }

  pose(frame, aspect) {
    const { landmarks: image, world } = frame
    if (image?.length !== 33 || world?.length !== 33 || world.some(p => !Number.isFinite(p.x+p.y+p.z))) return false
    const swap = this.reference?.side < 0 && image[11].x < image[12].x && performance.now() - this.faceSeen > 270
    const visible = (...ids) => ids.every(i => {
      const p = image[swap ? flipSide(i) : i]
      return p.visibility > .46 && p.x > -.04 && p.x < 1.04 && p.y > -.04 && p.y < 1.04
    })
    if (!visible(11, 12)) return false
    this.lastSeen = performance.now()
    this.active = true
    // The preview is mirrored. Swap anatomical sides AND reverse screen X.
    // In avatar space +X points to the avatar's left, +Z to the camera.
    const p = world.map((point, i) => mirror(swap ? world[flipSide(i)] : point))
    const shoulders = midpoint(p[11], p[12]), hips = midpoint(p[23], p[24])
    const vertical = visible(23, 24) ? vector(hips, shoulders) : Y.clone()
    const across = vector(p[11], p[12])
    const hipAxis = visible(23, 24) ? vector(p[23], p[24]) : across
    if (this.reference?.side && (this.reference.side > 0 || swap)) {
      // Remove the depth bias observed at the reference pose before deriving
      // the trunk axes. Never rotate or reflect the skinned scene itself.
      vertical.z += this.reference.lean * vertical.y
      vertical.normalize()
      const correction = (swap ? -1 : 1) * this.reference.tilt
      across.applyAxisAngle(Y, correction)
      if (hipAxis !== across) hipAxis.applyAxisAngle(Y, correction)
      if (swap) hipAxis.lerp(across, .84).normalize()
    }
    const pelvis = basis(hipAxis, Y.clone().lerp(vertical, .32), ID)
    const chest = this.chest = basis(across, vertical, pelvis)
    this.target('Hips', pelvis)
    const spine = ['Spine', 'Spine1', 'Spine2'].filter(k => this.rig.bones[k])
    let parent = pelvis
    spine.forEach((bone, index) => {
      const delta = pelvis.clone().slerp(chest, (index + 1) / spine.length)
      this.target(bone, delta, parent)
      parent = delta
    })
    if (this.faceQ && this.lastSeen - this.faceSeen < 250) this.head(this.faceQ, chest)
    else if (visible(0, 7, 8)) {
      const left = vector(p[7], p[8])
      const forward = p[0].clone().sub(midpoint(p[7], p[8])).addScaledVector(vertical, .028)
      this.head(swap ? chest : basis(left, forward.cross(left), chest), chest)
    }
    for (const [side, i, sign] of [['Left', 1, 1], ['Right', 0, -1]]) {
      this.target(side + 'Shoulder', chest, chest)
      if (visible(11+i, 13+i, 15+i)) {
        const arm = this.chain(side+'Arm', side+'ForeArm', side+'Hand', p[11+i], p[13+i], p[15+i], chest, false, sign)
        if (arm && visible(17+i, 19+i)) {
          const hand = vector(p[15+i], midpoint(p[17+i], p[19+i]))
          const wrist = this.bindDirection(side+'ForeArm', side+'Hand').applyQuaternion(arm)
          if (valid(hand)) this.target(side+'Hand', limitSwing(wrist, hand, 1.15).multiply(arm), arm)
        }
      }
      if (visible(23+i, 25+i, 27+i)) {
        const leg = this.chain(side+'UpLeg', side+'Leg', side+'Foot', p[23+i], p[25+i], p[27+i], pelvis, true, sign)
        if (leg && visible(29+i, 31+i)) {
          const toe = vector(p[29+i], p[31+i])
          toe.y = clamp(toe.y + .18, -.72, .67)
          const forward = Z.clone().applyQuaternion(pelvis)
          if (swap) toe.copy(forward)
          if (valid(toe)) this.target(side+'Foot', limitSwing(forward, toe.normalize(), 1.44).multiply(pelvis), leg)
        }
      }
    }
    if (visible(23, 24, 27, 28)) {
      const hipX = (image[23].x + image[24].x) * .5
      const floorY = Math.max(image[27].y, image[28].y)
      const projected = clamp((floorY - image[0].y) / .88, .25, 1.2)
      this.reference ??= { hipX, floorY, projected }
      const scale = this.rig.height / this.reference.projected
      this.position.x = clamp((this.reference.hipX - hipX) * aspect * scale, -.79, .79)
      this.position.y = clamp((this.reference.floorY - floorY - .012) * scale, 0, .65)
    } else this.position.set(0, 0, 0)
    return true
  }

  update(dt) {
    const now = performance.now()
    const lost = now - Math.max(this.lastSeen, this.faceSeen) > 420
    const { root, bones, rest } = this.rig
    const tau = .16 * this.smoothing ** 2
    const alpha = tau === 0 ? 1 : 1 - Math.exp(-dt / tau)
    if (lost) {
      this.targets.clear()
      this.position.set(0, 0, 0)
    }
    for (const [name, initial] of this.idle) {
      const bone = bones[name]
      const stale = now - (this.seen.get(name) ?? -Infinity) > 205
      const goal = stale ? initial : this.targets.get(name) || initial
      // Increase bandwidth for deliberate swings while damping sub-degree jitter.
      const motion = 1 - Math.abs(bone.quaternion.dot(goal))
      const response = motion > .0002 && tau > 0 ? 1 - Math.exp(-dt * (1 + Math.min(3, motion * 100)) / tau) : alpha
      bone.quaternion.slerp(goal, lost || stale ? 1 - Math.exp(-dt * 11) : response)
    }
    for (const [key, value] of Object.entries(this.expression)) {
      const score = now - this.faceSeen < 270 ? value : 0
      this.blend[key] = MathUtils.lerp(this.blend[key] ?? 0, score, alpha)
    }
    this.avatar.appearance.expression(this.blend)
    root.position.x = MathUtils.lerp(root.position.x, this.position.x, alpha)
    // Pin the lowest sole to the ground. A lifted knee stays free while the
    // planted leg determines the pelvis height during a squat or step.
    root.getWorldPosition(this.origin)
    let floor = Infinity
    for (const name of ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase']) {
      if (!bones[name]) continue
      bones[name].getWorldPosition(this.foot)
      floor = Math.min(floor, this.foot.y - this.origin.y - rest[name].point.y * root.scale.y)
    }
    root.position.y = MathUtils.lerp(root.position.y, this.position.y - floor, alpha)
    if (lost && now - Math.max(this.lastSeen, this.faceSeen) > 860) this.stop(this.reference)
  }
}
