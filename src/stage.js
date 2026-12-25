import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { makeSky } from './sky.js'

const RADIUS = 18
const TAU = Math.PI * 2

function texture(size, draw) {
  const canvas = document.createElement('canvas')
  canvas.height = canvas.width = size
  const ctx = canvas.getContext('2d')
  ctx.translate(size / 2, size / 2)
  draw(ctx, size / 2)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function decal(width, map, additive = false) {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, width), new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, map,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  }))
  plane.rotation.x = -Math.PI / 2
  return plane
}

function makeLandingPad() {
  const map = texture(1024, (ctx, r) => {
    const stroke = (radius, width, color, start = 0, extent = TAU) => {
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.arc(0, 0, radius, start, start + extent)
      ctx.stroke()
    }
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
    glow.addColorStop(0, '#0ecbfd12')
    glow.addColorStop(.71, '#17f2fc08')
    glow.addColorStop(.78, '#16cff72a')
    glow.addColorStop(.83, '#11d6ff0d')
    glow.addColorStop(1, '#16cbef00')
    ctx.fillStyle = glow
    ctx.fillRect(-r, -r, r * 2, r * 2)
    stroke(335, 1.5, '#52c7ff68')
    stroke(394, 1.8, '#54eaffc2')
    stroke(424, 1.5, '#6ae5ff56')
    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = i % 5 === 0 ? '#81fcffb0' : '#82eafa63'
      ctx.fillRect(-1, 368, i % 5 === 0 ? 3 : 2, i % 5 === 0 ? 15 : 7)
      ctx.rotate(TAU / 120)
    }
    for (let i = 0; i < 4; i++) {
      ctx.shadowBlur = 13
      ctx.shadowColor = '#1ceaff'
      stroke(402, 5, '#3cf5ff', .055, Math.PI / 2 - .11)
      stroke(420, 6, '#4ceeffda', .17, .29)
      stroke(420, 6, '#4ceeffda', Math.PI / 2 - .46, .29)
      ctx.shadowBlur = 0
      ctx.beginPath()
      ctx.moveTo(0, 416)
      ctx.lineTo(13, 441)
      ctx.lineTo(-13, 441)
      ctx.closePath()
      ctx.fillStyle = '#8ffcff'
      ctx.fill()
      ctx.rotate(TAU / 4)
    }
  })
  const pad = decal(2.28, map, true)
  pad.position.y = .004
  return pad
}

function perimeter(scene) {
  const barrier = new THREE.Mesh(new THREE.CylinderGeometry(RADIUS, RADIUS, .34, 128, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x121d33, roughness: .7, side: THREE.DoubleSide }))
  barrier.position.y = .16
  scene.add(barrier)
  const rim = new THREE.Mesh(new THREE.TorusGeometry(RADIUS - .055, .021, 6, 160), new THREE.MeshBasicMaterial({ color: 0x55cfff }))
  rim.rotation.x = Math.PI / 2
  rim.position.y = .24
  scene.add(rim)
  const n = 36
  const geometry = new THREE.BoxGeometry()
  const towers = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color: 0x1b2942 }), n)
  const lights = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ color: 0x73faff }), n)
  const dummy = new THREE.Object3D()
  for (let i = 0; i < n; i++) {
    const a = TAU * (i + .5) / n
    const h = i % 3 === 1 ? 1.12 : .52
    const place = (mesh, depth, y, xSize, ySize, zSize) => {
      dummy.position.set(Math.sin(a) * depth, y, Math.cos(a) * depth)
      dummy.rotation.y = a
      dummy.scale.set(xSize, ySize, zSize)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    }
    place(towers, RADIUS - .03, h / 2, .28, h, .3)
    place(lights, RADIUS - .19, h * .64, .056, h * .55, .02)
  }
  scene.add(towers, lights)
  return barrier
}

export function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x142440)
  scene.fog = new THREE.FogExp2(0x39557d, .032)
  const camera = new THREE.PerspectiveCamera(38, 1, .035, 205)
  const environmentGroup = new THREE.Group(), subjects = new THREE.Group()
  scene.add(environmentGroup, subjects)
  const sky = makeSky()
  environmentGroup.add(sky)
  const environment = new RoomEnvironment()
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(environment, .035, .1, 100, { size: 128 }).texture
  scene.environmentIntensity = .51
  environment.dispose()
  pmrem.dispose()

  const key = new THREE.DirectionalLight(0xfff7f1, 1.87)
  key.castShadow = true
  key.shadow.mapSize.set(768, 768)
  Object.assign(key.shadow.camera, { left: -3, right: 3, bottom: -3, top: 3, near: .1, far: 14 })
  key.shadow.bias = -.00025
  key.shadow.normalBias = .009
  const rim = new THREE.DirectionalLight(0x56cbff, 2.48)
  rim.position.set(3, 2.5, -4)
  scene.add(new THREE.HemisphereLight(0xd9edff, 0x6379b2, .69), key, key.target, rim)

  const floor = new THREE.Mesh(new THREE.CircleGeometry(RADIUS, 128), new THREE.MeshStandardMaterial({
    color: 0x111e30, roughness: .8, metalness: .48,
  }))
  floor.rotation.x = -Math.PI / 2
  environmentGroup.add(floor)
  const grid = new THREE.GridHelper(RADIUS * 2, RADIUS * 4, 0x6dabc6, 0x6991ba)
  grid.position.y = .002
  grid.material.transparent = true
  grid.material.opacity = .26
  grid.material.depthWrite = false
  grid.material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 planePos;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nplanePos=position.xz;')
    shader.fragmentShader = 'varying vec2 planePos;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a*=1.-smoothstep(10.,18.,length(planePos));\n#include <opaque_fragment>')
  }
  const pad = makeLandingPad()
  environmentGroup.add(grid, pad)
  const barrier = perimeter(environmentGroup)
  const receiver = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 4.5), new THREE.ShadowMaterial({ color: 0x060c19, opacity: .47, depthWrite: false }))
  receiver.rotation.x = -Math.PI / 2
  receiver.receiveShadow = true
  subjects.add(receiver)
  const shadow = decal(1.28, texture(128, (ctx, r) => {
    const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
    fill.addColorStop(0, '#020613e0')
    fill.addColorStop(.42, '#0206137c')
    fill.addColorStop(1, '#02061300')
    ctx.fillStyle = fill
    ctx.fillRect(-r, -r, 2 * r, 2 * r)
  }))
  shadow.scale.y = .69
  shadow.renderOrder = 1
  subjects.add(shadow)
  scene.updateMatrixWorld(true)

  const offset = new THREE.Vector3(-3.5, 6, 3.2)
  const previous = new THREE.Matrix4()
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { stillFrame: { value: null } },
    vertexShader: 'varying vec2 coords; void main(){coords=uv; gl_Position=vec4(position.xy,1.,1.);}',
    fragmentShader: 'uniform sampler2D stillFrame; varying vec2 coords; void main(){gl_FragColor=texture2D(stillFrame,coords);}',
    depthTest: false, depthWrite: false,
  }))
  backdrop.frustumCulled = false
  backdrop.renderOrder = -20
  backdrop.visible = false
  scene.add(backdrop)
  let cache, still = 0, gridVisible
  canvas.addEventListener('webglcontextrestored', () => { still = 0 })
  function render(position, shift) {
    key.position.copy(position).add(offset)
    key.target.position.copy(position)
    sky.position.copy(camera.position)
    receiver.position.set(position.x + .5, .001, position.z - .52)
    shadow.position.set(position.x + shift.x, .006, position.z + shift.z)
    shadow.material.opacity = Math.max(.1, 1 - (position.y + Math.max(0, shift.y)) * .8)

    // In a fixed view the entire arena is static. Cache the resolved colour
    // buffer so that tracking shares the GPU only with the avatar and shadows.
    camera.updateMatrixWorld()
    const { width, height } = canvas
    if (cache?.image.width !== width || cache?.image.height !== height) {
      cache?.dispose()
      cache = new THREE.FramebufferTexture(width, height)
      backdrop.material.uniforms.stillFrame.value = cache
      still = 0
    }
    if (!camera.matrixWorld.equals(previous) || grid.visible !== gridVisible) {
      previous.copy(camera.matrixWorld)
      gridVisible = grid.visible
      still = 0
    }
    if (++still === 4) {
      subjects.visible = false
      renderer.render(scene, camera)
      renderer.copyFramebufferToTexture(cache)
      subjects.visible = true
    }
    environmentGroup.visible = still < 4
    backdrop.visible = still >= 4
    renderer.render(scene, camera)
  }
  return { scene, subjects, renderer, camera, grid, floor, barrier, render, radius: RADIUS }
}
