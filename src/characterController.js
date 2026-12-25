import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

const Y = new THREE.Vector3(0, 1, 0)
const DOWN = new THREE.Vector3(0, -1, 0)
const keys = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'run', ShiftRight: 'run', Space: 'jump',
}
const smooth = (speed, dt) => 1 - Math.exp(-speed * dt)

export class CharacterController {
  constructor(stage) {
    this.stage = stage
    this.actor = new THREE.Group()
    this.actor.rotation.y = -.29
    stage.subjects.add(this.actor)
    this.velocity = new THREE.Vector3()
    this.direction = new THREE.Vector3()
    this.targetRotation = new THREE.Quaternion()
    this.airSpeed = 0
    this.grounded = true
    this.keys = new Set()
    this.live = false
    this.joystick = new THREE.Vector2()
    this.ray = new THREE.Raycaster()
    this.bounds = new THREE.Mesh(new THREE.CylinderGeometry(stage.radius - .32, stage.radius - .32, 30, 128, 1, true),
      new THREE.MeshBasicMaterial({ side: THREE.BackSide }))
    this.focus = new THREE.Vector3()
    this.offset = new THREE.Vector3()
    this.probe = new THREE.Vector3()
    // Keep the user's requested orbit separate from the collision-limited camera.
    this.desired = stage.camera.clone()
    this.controls = new OrbitControls(this.desired, stage.renderer.domElement)
    Object.assign(this.controls, {
      enablePan: false, enableDamping: true, dampingFactor: .095, rotateSpeed: .63,
      minDistance: 1.04, maxDistance: 9.5, minPolarAngle: .12, maxPolarAngle: Math.PI / 2 + .30,
    })
    this.resetView()
    this.bindInput()
  }

  get height() { return this.avatar?.rig.height ?? 1.8 }
  get position() { return this.actor.position }

  setAvatar(avatar) {
    if (this.avatar) {
      this.avatar.rig.root.removeFromParent()
      this.avatar.overlay.removeFromParent()
    }
    this.avatar = avatar
    this.actor.add(avatar.rig.root)
    this.stage.subjects.add(avatar.overlay)
    this.resetView()
  }

  bindInput() {
    window.addEventListener('keydown', event => {
      if (!(event.code in keys) || this.live || event.altKey || event.ctrlKey || event.metaKey) return
      if (document.querySelector('dialog[open]') || event.target.matches('input,textarea,select,[contenteditable]')) return
      if (event.code === 'Space' && event.target.matches('button:focus-visible')) return
      event.preventDefault()
      if (!event.repeat) this.press(event.code, true)
    })
    window.addEventListener('keyup', event => {
      if (event.code in keys) this.press(event.code, false)
    })
    window.addEventListener('blur', () => this.release())
    document.addEventListener('visibilitychange', () => this.release())
  }

  press(code, value) {
    if (value) this.keys.add(code)
    else this.keys.delete(code)
    const action = keys[code]
    document.querySelector('[data-key=' + action + ']')?.classList.toggle('pressed', value)
    if (action === 'jump' && value && this.grounded && !this.live) {
      this.airSpeed = 5.38
      this.grounded = false
    }
  }

  release() {
    for (const code of this.keys) this.press(code, false)
    this.joystick.set(0, 0)
  }

  setLive(value) {
    this.live = value
    this.release()
    this.velocity.set(0, 0, 0)
    this.airSpeed = this.position.y = 0
    this.grounded = true
    if (value) {
      this.actor.rotation.y = 0
      this.resetView()
    }
  }

  resetView(direction = 'front') {
    const { controls, desired } = this
    const factor = Math.max(1, Math.min(1.7, (this.live ? .75 : .55) / this.stage.camera.aspect))
    this.focus.copy(this.position)
    this.focus.y = .47 * this.height
    controls.target.copy(this.focus)
    const offset = { front: [0, .30, 4.35], side: [4.35, .30, 0], top: [0, 4.2, .58], back: [0, .30, -4.35] }[direction]
    desired.position.fromArray(offset).multiplyScalar(factor * this.height / 1.8).add(this.focus)
    controls.enableDamping = false
    controls.update()
    controls.enableDamping = true
    this.arm = desired.position.distanceTo(this.focus)
    this.updateCamera(1)
  }

  resetPosition() {
    this.position.set(0, 0, 0)
    this.actor.rotation.y = this.live ? 0 : -.29
    this.airSpeed = 0
    this.grounded = true
    this.velocity.set(0, 0, 0)
    this.release()
    this.resetView()
  }

  move(dt) {
    const held = (a, b) => Number(this.keys.has(a) || this.keys.has(b))
    const x = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft') + this.joystick.x
    const z = held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp') + this.joystick.y
    const run = held('ShiftLeft', 'ShiftRight') || this.joystick.length() > .85
    this.direction.set(x, 0, z).clampLength(0, 1).applyAxisAngle(Y, this.controls.getAzimuthalAngle())
    if (this.direction.lengthSq() > .001) {
      this.targetRotation.setFromAxisAngle(Y, Math.atan2(this.direction.x, this.direction.z))
      this.actor.quaternion.rotateTowards(this.targetRotation, dt * 13)
    }
    this.velocity.lerp(this.direction.multiplyScalar(run ? 4.55 : 1.8), smooth(this.grounded ? 15 : 6, dt))
    if (this.velocity.lengthSq() < .0001) this.velocity.set(0, 0, 0)
    const pos = this.position
    pos.addScaledVector(this.velocity, dt)
    const radius = Math.hypot(pos.x, pos.z)
    const edge = this.stage.radius - 1.23
    if (radius > edge) {
      pos.x *= edge / radius
      pos.z *= edge / radius
    }
    this.probe.copy(pos).y += .65
    this.ray.set(this.probe, DOWN)
    this.ray.far = 5
    const floor = this.ray.intersectObject(this.stage.floor, false)[0]
    const groundY = floor?.point.y ?? 0
    pos.y += this.airSpeed * dt - 8.75 * dt * dt
    this.airSpeed -= 17.5 * dt
    this.grounded = this.airSpeed <= 0 && pos.y <= groundY + .002
    if (this.grounded) {
      pos.y = groundY
      this.airSpeed = 0
    }
    const speed = this.velocity.length()
    return !this.grounded ? 'Jump' : speed < .15 ? 'Idle' : speed > 2.68 ? 'Run' : 'Walk'
  }

  updateCamera(dt) {
    const { desired, controls, stage, focus, offset } = this
    const { camera, floor } = stage
    this.probe.copy(this.position)
    this.probe.y = .47 * this.height + this.position.y * .79
    focus.lerp(this.probe, smooth(18, dt))
    desired.position.add(offset.subVectors(focus, controls.target))
    controls.target.copy(focus)
    controls.update(dt)
    offset.subVectors(desired.position, focus)
    const distance = offset.length()
    offset.normalize()
    // A ray through the centre could clear a low rail while hiding the feet.
    // Project the arm onto the horizontal plane and lift it at the perimeter.
    this.probe.set(offset.x, 0, offset.z).normalize()
    this.ray.set(focus, this.probe)
    this.ray.far = distance
    const rail = this.ray.intersectObject(this.bounds, false)[0]
    if (rail) {
      // Compress the arm as well as lifting it. Approach obstructions smoothly
      // without sending the view straight overhead a step from the edge.
      const blend = 1 - THREE.MathUtils.smoothstep(rail.distance / distance, 0, 1)
      const rise = Math.max(offset.y * distance, blend * distance * .64)
      if (rail.distance < Math.hypot(offset.x, offset.z) * distance) {
        offset.copy(this.probe).multiplyScalar(rail.distance).setY(rise)
      } else offset.multiplyScalar(distance)
    } else offset.multiplyScalar(distance)
    let armLength = offset.length()
    if (focus.y + offset.y < .16) {
      offset.y = .16 - focus.y
      armLength = offset.length()
    }
    offset.normalize()
    this.ray.set(focus, offset)
    this.ray.far = armLength + .14
    const obstruction = this.ray.intersectObject(floor, false)[0]
    const limit = obstruction ? Math.max(.24, obstruction.distance - .14) : armLength
    this.arm = Math.min(limit, THREE.MathUtils.lerp(this.arm, limit, smooth(13, dt)))
    camera.position.copy(focus).addScaledVector(offset, this.arm)
    camera.position.y = Math.max(camera.position.y, .115)
    camera.lookAt(focus)
  }

  update(dt, tracker) {
    const { animator, overlay } = this.avatar
    const state = this.live ? 'Idle' : this.move(dt)
    if (this.live && tracker.active) {
      if (animator.state) animator.stop()
      tracker.update(dt)
    } else {
      animator.play(state, state === 'Jump' || animator.state === 'Jump' ? .115 : .20)
      animator.mixer.update(dt)
    }
    overlay.update()
    this.updateCamera(dt)
  }
}
