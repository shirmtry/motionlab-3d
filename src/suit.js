import * as THREE from 'three'

// Accessory dimensions use Nova's native centimetres. All parts are children
// of real animated bones, so the suit works in both control modes.
export function outfit(rig) {
  const shell = new THREE.MeshStandardMaterial({ color: 0xe4edf7, roughness: .32, metalness: .36 })
  const inset = new THREE.MeshStandardMaterial({ color: 0x152032, roughness: .41, metalness: .55 })
  const glass = new THREE.MeshStandardMaterial({ color: 0x07192c, roughness: .16, metalness: .61 })
  const glow = new THREE.MeshBasicMaterial({ color: 0x4effff })
  const metal = new THREE.MeshStandardMaterial({ color: 0x45566a, metalness: .82, roughness: .29 })
  for (const mesh of rig.meshes) {
    mesh.material.dispose()
    mesh.material = mesh.name.includes('Joints') ? inset : shell
  }
  const { Head, Spine2 } = rig.bones
  function mount(bone, geometry, material, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.castShadow = material !== glow
    bone.add(mesh)
    return mesh
  }
  const waist = mount(rig.bones.Spine, new THREE.CylinderGeometry(7.5, 7.15, 16, 28), inset, 0, 2.4, -.4)
  waist.scale.z = .9
  for (const y of [-2.4, .3, 3, 5.7]) {
    const trim = mount(rig.bones.Spine, new THREE.CylinderGeometry(7.75, 7.62, 1.1, 28), metal, 0, y, -.4)
    trim.scale.z = .91
  }
  // Each row is height, half-width, front and back extent of a helmet section.
  function panel(rows, material, arc = Math.PI, segments = 48) {
    const vertices = [], indices = []
    rows.forEach(([y, width, front, back, slope = 0], j) => {
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments * 2 - 1) * arc
        const c = Math.cos(a), s = Math.sin(a)
        vertices.push(width * s, y + slope * s * s, (front + back) * .5 + (front - back) * c * .5)
        if (j && i) {
          const k = j * (segments + 1) + i
          indices.push(k - segments - 2, k - segments - 1, k, k, k - 1, k - segments - 2)
        }
      }
    })
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return mount(Head, geometry, material)
  }
  panel([[-6.4, 1, 9, 6], [-6, 4.2, 11, 2], [-3.5, 6.6, 13, -6], [-.2, 8.6, 14.25, -9.5],
    [3.8, 9.5, 14.65, -11.2], [9, 9.86, 14, -12.4], [13.1, 9.62, 14, -12],
    [16.3, 9, 12.7, -10.5], [18.9, 7.35, 10.4, -8.4], [21, 4.7, 6.8, -6], [22.1, 1, 2, -.3], [22.16, 0, .7, .7]], shell)
  panel([[-1.1, 9.6, 14.5, -11, 4.8], [.1, 10, 15.1, -11.2, 4.1], [6, 10.2, 15.3, -11.7, 1],
    [11.7, 10.2, 14.9, -11.9, .1], [12.9, 9.9, 14.3, -11.9, -.1]], inset, 1.49)
  panel([[.65, 10.05, 15.32, -11, 4.5], [5.9, 10.4, 15.9, -11.4, .5],
    [11.1, 10.25, 15.2, -11.5, -.3], [11.65, 10.16, 15.05, -11.5, -.42]], glass, 1.32)
  const eyes = panel([[5.95, 10.53, 16.02, -11.38, 1.35], [6.72, 10.53, 15.99, -11.38, 1.04]], glow, 1.1)
  const ring = new THREE.TorusGeometry(2.72, .26, 8, 32)
  const disk = new THREE.CylinderGeometry(3.68, 3.68, 1.52, 32)
  for (const sign of [-1, 1]) {
    mount(Head, disk, inset, sign * 9.5, 6.9, -1.3).rotation.z = Math.PI / 2
    mount(Head, ring, glow, sign * 10.34, 6.9, -1.3).rotation.y = Math.PI / 2
    const cap = mount(Head, disk, metal, sign * 10.3, 6.9, -1.3)
    cap.scale.set(.58, .4, .58)
    cap.rotation.z = Math.PI / 2
  }
  const plate = mount(Spine2, new THREE.OctahedronGeometry(1), inset, 0, 6.2, 11.3)
  plate.scale.set(3.2, 4.7, 1.53)
  plate.rotation.x = -.49
  const core = mount(Spine2, new THREE.OctahedronGeometry(1), glow, 0, 6.66, 12.33)
  core.scale.set(1.55, 2.65, .92)
  core.rotation.x = -.49
  for (const s of ['Left', 'Right']) {
    const sign = s === 'Left' ? 1 : -1
    const upper = rig.bones[s + 'Arm']
    const cap = mount(upper, new THREE.SphereGeometry(1, 24, 16), shell, 4.0 * sign, 0, .1)
    cap.scale.set(8.95, 7.65, 8.05)
    const cuff = mount(upper, new THREE.CylinderGeometry(6.84, 6.84, 2.42, 32), inset, 9.6 * sign, 0, .1)
    cuff.rotation.z = Math.PI / 2
    const line = mount(upper, new THREE.CylinderGeometry(6.93, 6.93, .54, 32, 1, true), glow, 9.6 * sign, 0, .1)
    line.rotation.z = Math.PI / 2
    const wrist = rig.bones[s + 'Hand']
    mount(wrist, new THREE.CylinderGeometry(3.89, 3.89, 2.8, 32), inset, -sign * 1.3).rotation.z = Math.PI / 2
    mount(wrist, new THREE.CylinderGeometry(3.97, 3.97, .59, 32, 1, true), glow, -sign * .9).rotation.z = Math.PI / 2
  }
  return {
    color: hex => shell.color.set(hex),
    expression: blend => {
      const blink = ((blend.eyeBlinkLeft || 0) + (blend.eyeBlinkRight || 0)) / 2
      eyes.scale.y = 1 - blink * .95
      eyes.position.y = 6.3 * blink * .95
      core.scale.x = 1.55 + (blend.jawOpen || 0) * 1.2
    },
  }
}
