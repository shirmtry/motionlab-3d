import * as THREE from 'three'

const SIDES = ['Left', 'Right']
const CORE = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head']
const LIMBS = ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase']
const REQUIRED = ['Hips', 'Spine', 'Neck', 'Head', ...SIDES.flatMap(side =>
  ['Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot'].map(b => side + b))]
const names = new Map()
for (const key of [...CORE, ...SIDES.flatMap(s => LIMBS.map(b => s + b))]) names.set(key.toLowerCase(), key)
for (const [alias, key] of Object.entries({ pelvis: 'Hips', chest: 'Spine1', upperchest: 'Spine2' })) names.set(alias, key)
for (const side of SIDES) {
  for (const [alias, key] of Object.entries({ upperarm: 'Arm', lowerarm: 'ForeArm', thigh: 'UpLeg', upperleg: 'UpLeg', lowerleg: 'Leg', calf: 'Leg', toes: 'ToeBase', clavicle: 'Shoulder' })) {
    names.set(side.toLowerCase() + alias, side + key)
  }
}

function boneName(input) {
  const key = input.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^.*mixamorig[0-9]*/, '')
    .replace(/^jbipl/, 'left').replace(/^jbipr/, 'right').replace(/^jbipc/, '')
  return names.get(key) || key
}

/** Capture an immutable bind pose in avatar space before the mixer touches it. */
export function buildRig(scene) {
  const bones = {}, meshes = []
  scene.traverse(node => {
    if (node.isBone) bones[boneName(node.name)] = node
    if (node.isMesh) {
      node.castShadow = true
      node.frustumCulled = false
      if (node.isSkinnedMesh) meshes.push(node)
    }
  })
  const missing = REQUIRED.filter(name => !bones[name])
  if (!meshes.length || missing.length) {
    throw new Error(!meshes.length ? 'Model cần có lưới gắn xương (SkinnedMesh).' : 'Thiếu xương Mixamo: ' + missing.slice(0, 5).join(', '))
  }
  const root = new THREE.Group(), view = new THREE.Group()
  root.add(view)
  view.add(scene)
  const position = k => bones[k].getWorldPosition(new THREE.Vector3())
  const left = position('LeftArm').sub(position('RightArm'))
  view.rotation.y = Math.atan2(left.z, left.x)
  root.updateMatrixWorld(true)
  const bounds = new THREE.Box3().setFromObject(scene, true)
  const size = bounds.max.y - bounds.min.y
  if (!Number.isFinite(size) || size < 1e-5) throw new Error('Không xác định được kích thước của model.')
  const hip = position('Hips')
  view.scale.setScalar(1.8 / size)
  view.position.set(-hip.x, -bounds.min.y, -hip.z).multiplyScalar(view.scale.x)
  root.updateMatrixWorld(true)
  const rest = {}
  for (const [name, bone] of Object.entries(bones)) {
    rest[name] = {
      q: bone.quaternion.clone(), p: bone.position.clone(), scale: bone.scale.clone(),
      world: bone.getWorldQuaternion(new THREE.Quaternion()), point: position(name),
      parent: bone.parent.getWorldQuaternion(new THREE.Quaternion()),
      parentScale: bone.parent.getWorldScale(new THREE.Vector3()).y,
    }
  }
  return { root, view, bones, rest, meshes, baseY: view.position.y, height: 1.8, calibrated: false }
}

// Extend each weighted vertex along its own segment in bind space. Scaling the
// bone non-uniformly instead would shear a bent elbow and its descendants.
function resizeSkin(mesh, adjustments) {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes
  if (!mesh.userData.bindVertices) mesh.userData.bindVertices = position.clone()
  const original = mesh.userData.bindVertices
  const transforms = mesh.skeleton.bones.map((bone, index) => {
    const adjustment = adjustments.get(bone)
    if (!adjustment) return null
    const toBone = new THREE.Matrix4().multiplyMatrices(mesh.skeleton.boneInverses[index], mesh.bindMatrix)
    const toVertex = new THREE.Matrix3().setFromMatrix4(toBone.clone().invert())
    const stretch = adjustment.change.clone().applyMatrix3(toVertex)
    return { toBone, stretch, axis: adjustment.axis }
  })
  const v = new THREE.Vector3(), local = new THREE.Vector3(), result = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(original, i)
    result.copy(v)
    for (let j = 0; j < 4; j++) {
      const weight = skinWeight.getComponent(i, j)
      const t = transforms[skinIndex.getComponent(i, j)]
      if (!weight || !t) continue
      local.copy(v).applyMatrix4(t.toBone)
      const along = THREE.MathUtils.clamp(local.dot(t.axis), 0, 1)
      result.addScaledVector(t.stretch, along * weight)
    }
    position.setXYZ(i, result.x, result.y, result.z)
  }
  position.needsUpdate = true
  mesh.geometry.computeBoundingSphere()
}

export function applyMeasurements(rig, profile) {
  const { bones, rest, view, root } = rig
  const adjustments = new Map()
  const length = (a, b) => rest[a].point.distanceTo(rest[b].point)
  const resize = (start, end, ratio, min = .72, max = 1.34) => {
    const p = rest[end].p
    const factor = THREE.MathUtils.clamp(ratio, min, max)
    bones[end].position.copy(p).multiplyScalar(factor)
    if (bones[end].parent === bones[start] && p.lengthSq() > 1e-8) {
      adjustments.set(bones[start], {
        axis: p.clone().divideScalar(p.lengthSq()), change: p.clone().multiplyScalar(factor - 1),
      })
    }
    return factor
  }
  const height = profile?.height ?? 1.8
  const leg = length('LeftUpLeg', 'LeftLeg') + length('LeftLeg', 'LeftFoot')
  const natural = profile ? (1.8 - leg) / Math.max(height - profile.thigh - profile.shin, height * .36) : 1
  const shoulderWidth = length('LeftArm', 'RightArm')
  const shoulderFactor = profile ? profile.shoulder * natural / shoulderWidth : 1
  let legDelta = 0
  for (const s of SIDES) {
    const arm = s + 'Arm', shoulder = s + 'Shoulder'
    let lateral = Math.abs(rest[arm].point.x)
    if (bones[shoulder]) {
      const x = Math.abs(rest[arm].point.x - rest[shoulder].point.x)
      const factor = resize(shoulder, arm, 1 + (shoulderFactor - 1) * lateral / Math.max(x, .01), .6, 1.65)
      lateral += x * (factor - 1)
    } else {
      bones[arm].position.copy(rest[arm].p).multiplyScalar(THREE.MathUtils.clamp(shoulderFactor, .78, 1.28))
      lateral *= THREE.MathUtils.clamp(shoulderFactor, .78, 1.28)
    }
    // A wrist is not a fingertip. Account for the hand before distributing the
    // remaining reach in the measured upper-arm to forearm ratio.
    const wrist = s + 'Hand', tip = s.toLowerCase() + 'handmiddle4'
    const hand = bones[tip] ? length(wrist, tip) : .18
    let armScale = 1, handScale = 1
    if (profile) {
      const reach = Math.max(.38, profile.span * natural / 2 - lateral)
      const segments = (profile.upperArm + profile.forearm) * natural
      handScale = THREE.MathUtils.clamp((reach - segments) / hand, .84, 1.16)
      armScale = (reach - hand * handScale) / segments
    }
    bones[wrist].scale.copy(rest[wrist].scale).multiplyScalar(handScale)
    for (const [from, to, metric] of [['Arm', 'ForeArm', 'upperArm'], ['ForeArm', 'Hand', 'forearm'], ['UpLeg', 'Leg', 'thigh'], ['Leg', 'Foot', 'shin']]) {
      const base = length(s + from, s + to)
      const isLeg = metric === 'shin' || metric === 'thigh'
      const ratio = profile ? profile[metric] * natural / base * (isLeg ? 1 : armScale) : 1
      const actual = resize(s + from, s + to, ratio)
      if (isLeg) legDelta += .5 * base * (actual - 1)
    }
  }
  view.position.y = rig.baseY + legDelta
  rig.calibrated = !!profile
  root.scale.setScalar(height / (1.8 + legDelta))
  rig.height = height
  for (const mesh of rig.meshes) resizeSkin(mesh, adjustments)
  root.updateMatrixWorld(true)
}

/** A lightweight overlay built from the actual posed joint positions. */
export function boneOverlay(rig) {
  const chain = [...CORE, ...SIDES.flatMap(s => LIMBS.map(b => s + b))].map(k => rig.bones[k]).filter(Boolean)
  const links = []
  for (const joint of chain) {
    let p = joint.parent
    while (p && !chain.includes(p)) p = p.parent
    if (p) links.push(chain.indexOf(p), chain.indexOf(joint))
  }
  const attr = new THREE.BufferAttribute(new Float32Array(3 * chain.length), 3)
  const geometry = new THREE.BufferGeometry().setAttribute('position', attr)
  const segments = new THREE.BufferGeometry().setAttribute('position', attr).setIndex(links)
  const group = new THREE.Group()
  const material = { depthTest: false, depthWrite: false, transparent: true, fog: false }
  const lines = new THREE.LineSegments(segments, new THREE.LineBasicMaterial({ ...material, color: 0x1effee }))
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({ ...material, color: 0xcfffff, size: 6, sizeAttenuation: false }))
  lines.renderOrder = 10
  points.renderOrder = 11
  lines.frustumCulled = points.frustumCulled = false
  group.add(lines, points)
  group.visible = false
  const v = new THREE.Vector3()
  group.update = () => {
    if (!group.visible) return
    chain.forEach((joint, i) => joint.getWorldPosition(v).toArray(attr.array, i * 3))
    attr.needsUpdate = true
  }
  return group
}
