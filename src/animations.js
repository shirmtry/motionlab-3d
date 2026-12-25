import * as THREE from 'three'

const motions = { Idle: /idle|standing/i, Walk: /walk/i, Run: /run|jog|sprint/i, Jump: /jump/i }

// Transfer a local delta through the two bind-parent reference frames. This
// also supports rigs whose local +Y follows a limb instead of Mixamo's +X.
function transferTrack(track, source, target, name) {
  const out = track.clone()
  const src = source.rest[name], dst = target.rest[name]
  const property = track.name.split('.').pop()
  out.name = target.bones[name].uuid + '.' + property
  if (property === 'quaternion') {
    if (source === target) return out
    const before = dst.parent.clone().invert().multiply(src.parent)
    const after = src.world.clone().invert().multiply(dst.world)
    const q = new THREE.Quaternion()
    for (let i = 0; i < out.values.length; i += 4) {
      q.fromArray(track.values, i).premultiply(before).multiply(after).normalize().toArray(out.values, i)
    }
  } else if (property === 'position' && name === 'Hips') {
    const v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0).applyQuaternion(dst.parent.clone().invert())
    for (let i = 0; i < out.values.length; i += 3) {
      const rise = v.fromArray(track.values, i).sub(src.p).applyQuaternion(src.parent).y * src.parentScale
      v.copy(dst.p).addScaledVector(up, rise / dst.parentScale).toArray(out.values, i)
    }
  } else return null // Keep calibrated segment lengths and leave locomotion to the controller.
  return out
}

function clipFor(name, source, target, clip) {
  const mapping = new Map(Object.entries(source.bones).map(([key, bone]) => [bone.name, key]))
  const tracks = []
  for (const track of clip.tracks) {
    const key = mapping.get(track.name.slice(0, track.name.lastIndexOf('.')))
    if (!key || !target.bones[key]) continue
    const result = transferTrack(track, source, target, key)
    if (result) tracks.push(result)
  }
  return new THREE.AnimationClip(name, clip.duration, tracks).optimize()
}

// Author a tuck, apex and landing relative to the avatar's idle pose.
function jumpClip(rig, idle) {
  const times = [0, .14, .28, .45, .62]
  const strength = [.06, .87, 1, .56, .06]
  const rotations = {
    Spine: [.19, -.05, 0], Neck: [-.15, .06, 0],
    LeftUpLeg: [-1.13, .07, -.09], LeftLeg: [1.36, 0, 0], LeftFoot: [.28, 0, 0],
    RightUpLeg: [.14, -.05, .06], RightLeg: [.77, 0, 0], RightFoot: [.24, 0, 0],
    LeftArm: [.69, 0, .52], RightArm: [-1.23, 0, -.4],
    LeftForeArm: [0, -.73, 0], RightForeArm: [0, .91, 0],
  }
  const tracks = []
  for (const [key, bone] of Object.entries(rig.bones)) {
    const prop = bone.uuid + '.quaternion'
    const start = idle.tracks.find(t => t.name === prop)
    if (!start) continue
    const initial = new THREE.Quaternion().fromArray(start.values)
    const delta = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rotations[key] || [0, 0, 0])))
    const parent = rig.rest[key].parent
    delta.premultiply(parent.clone().invert()).multiply(parent)
    const values = strength.flatMap(f => new THREE.Quaternion().slerp(delta, f).multiply(initial).toArray())
    tracks.push(new THREE.QuaternionKeyframeTrack(prop, times, values))
  }
  return new THREE.AnimationClip('Jump', times.at(-1), tracks).optimize()
}

export function createAnimator(rig, clips, fallback) {
  const mixer = new THREE.AnimationMixer(rig.root)
  const actions = {}, library = {}
  for (const [name, pattern] of Object.entries(motions)) {
    const own = clips.find(clip => pattern.test(clip.name))
    let motion = own && clipFor(name, rig, rig, own)
    if (!motion?.tracks.length) {
      motion = name === 'Jump' ? jumpClip(rig, library.Idle) : clipFor(name, fallback.rig, rig, fallback.clips.find(c => pattern.test(c.name)))
    }
    library[name] = motion
    actions[name] = mixer.clipAction(motion)
  }
  actions.Jump.setLoop(THREE.LoopOnce, 1).clampWhenFinished = true
  let state = null
  function play(name, duration = .19) {
    if (name === state) return
    const previous = actions[state]
    const action = actions[name].reset().setEffectiveWeight(1).setEffectiveTimeScale(1)
    if (previous) {
      if ((state === 'Run' && name === 'Walk') || (state === 'Walk' && name === 'Run')) {
        action.time = previous.time / previous.getClip().duration * action.getClip().duration
      }
      action.crossFadeFrom(previous, duration, false)
    }
    action.play()
    state = name
  }
  function stop() {
    mixer.stopAllAction()
    state = null
  }
  play('Idle')
  mixer.update(0)
  return { play, stop, mixer, actions, get state() { return state } }
}
