import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import decoderWasm from 'three/addons/libs/draco/gltf/draco_decoder.wasm?url'
import decoderJs from 'three/addons/libs/draco/gltf/draco_wasm_wrapper.js?url'
import { buildRig, boneOverlay } from './rig.js'
import { createAnimator } from './animations.js'
import { outfit } from './suit.js'

function dispose(root) {
  const textures = new Set(), materials = new Set(), skeletons = new Set()
  root.traverse(obj => {
    obj.geometry?.dispose()
    obj.customDepthMaterial?.dispose()
    if (obj.skeleton) skeletons.add(obj.skeleton)
    if (obj.material) for (const mat of [obj.material].flat()) materials.add(mat)
  })
  for (const mat of materials) {
    for (const value of Object.values(mat)) if (value?.isTexture) textures.add(value)
    mat.dispose()
  }
  for (const t of textures) {
    t.dispose()
    t.image?.close?.()
  }
  for (const s of skeletons) s.dispose()
}

function setUpCustomModel(scene) {
  const materials = new Map(), expressions = []
  scene.traverse(obj => {
    if (!obj.isMesh) return
    // An imported material may own a short-lived ImageBitmap. Keep its shadow
    // uniforms out of Three's shared depth material when switching avatars.
    obj.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
    for (const mat of [obj.material].flat()) if (mat.color) materials.set(mat, mat.color.clone())
    for (const [name, index] of Object.entries(obj.morphTargetDictionary || {})) {
      const key = name.replace(/^.*[.:]/, '').replace(/_/g, '').toLowerCase()
      expressions.push({ mesh: obj, key, index })
    }
  })
  return {
    color: hex => {
      const tint = new THREE.Color(hex)
      for (const [mat, base] of materials) mat.color.copy(base).multiply(tint)
    },
    expression: blend => {
      if (!expressions.length) return
      const values = {}
      for (const [name, amount] of Object.entries(blend)) values[name.toLowerCase()] = amount
      for (const { mesh, key, index } of expressions) {
        if (key in values) mesh.morphTargetInfluences[index] = values[key]
      }
    },
  }
}

function makeAvatar(gltf, name, fallback) {
  const rig = buildRig(gltf.scene)
  const appearance = fallback ? setUpCustomModel(rig.root) : outfit(rig)
  const animator = createAnimator(rig, gltf.animations, fallback)
  const overlay = boneOverlay(rig)
  return {
    name, rig, animator, overlay, appearance, clips: gltf.animations,
    dispose() {
      animator.stop()
      animator.mixer.uncacheRoot(rig.root)
      dispose(rig.root)
      dispose(overlay)
    },
  }
}

export async function loadDefault() {
  const file = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/Nova.glb')
  return makeAvatar(file, 'Nova')
}

export async function loadLocal(files, fallback) {
  const source = files.find(file => /\.(?:gltf|glb)$/i.test(file.name))
  if (!source) throw new Error('Chọn tệp .glb hoặc .gltf kèm các tệp tài nguyên.')
  const urls = new Map()
  const manager = new THREE.LoadingManager()
  manager.setURLModifier(url => {
    if (/^(data:|blob:)/i.test(url)) return url
    const key = decodeURIComponent(url.split('/').pop())
    const file = files.find(f => f.name === key)
    if (!file) throw new Error('Hãy chọn thêm tệp đi kèm ' + key + ' cùng với model.')
    if (!urls.has(file)) urls.set(file, URL.createObjectURL(file))
    return urls.get(file)
  })
  const draco = new DRACOLoader(new THREE.LoadingManager().setURLModifier(url => url.endsWith('.wasm') ? decoderWasm : decoderJs))
  const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).setDRACOLoader(draco)
  let data
  try {
    data = await loader.parseAsync(await source.arrayBuffer(), '')
    return makeAvatar(data, source.name.replace(/\.[^.]+$/, ''), fallback)
  } catch (error) {
    if (data) dispose(data.scene)
    if (/^(Thiếu|Model|Không|Hãy)/.test(error.message)) throw error
    throw new Error('Không đọc được model. Kiểm tra định dạng glTF 2.0, tệp đi kèm và rig Mixamo.')
  } finally {
    for (const url of urls.values()) URL.revokeObjectURL(url)
    draco.dispose()
  }
}

// Render the actual selected avatar to the HUD without a second WebGL context.
export function drawPortrait(avatar, stage, canvas) {
  const { scene, renderer } = stage
  const { bones, root } = avatar.rig
  const parent = root.parent
  const preview = new THREE.Scene()
  preview.environment = scene.environment
  preview.environmentIntensity = .79
  const light = new THREE.DirectionalLight(0xe2f7ff, 2.25)
  light.position.set(-2, 4, 3)
  preview.add(root, light, new THREE.HemisphereLight(0xe4f7ff, 0x94cafb, 1.15))
  const camera = new THREE.PerspectiveCamera(30, 1, .01, 8)
  const focus = bones.Head.getWorldPosition(new THREE.Vector3())
  const ratio = avatar.rig.height / 1.8
  focus.y -= .037 * ratio
  camera.position.copy(focus).addScaledVector(new THREE.Vector3(.36, .08, .96), ratio)
  camera.lookAt(focus)
  const size = canvas.width
  const rect = renderer.getViewport(new THREE.Vector4())
  const alpha = renderer.getClearAlpha()
  const offscreen = new THREE.WebGLRenderTarget(size, size, { samples: 2, colorSpace: THREE.SRGBColorSpace })
  renderer.setClearAlpha(0)
  renderer.setRenderTarget(offscreen)
  renderer.render(preview, camera)
  const pixels = new Uint8Array(4 * size * size)
  renderer.readRenderTargetPixels(offscreen, 0, 0, size, size, pixels)
  const ctx = canvas.getContext('2d')
  const data = ctx.createImageData(size, size)
  for (let i = 0; i < size; i++) {
    data.data.set(pixels.subarray(4 * size * i, 4 * size * (i + 1)), (size - 1 - i) * 4 * size)
  }
  ctx.putImageData(data, 0, 0)
  renderer.setRenderTarget(null)
  renderer.setViewport(rect)
  renderer.setClearAlpha(alpha)
  offscreen.dispose()
  preview.remove(root)
  parent?.add(root)
}
