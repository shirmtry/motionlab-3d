import './style.css'
import { createStage } from './stage.js'
import { CharacterController } from './characterController.js'
import { drawPortrait, loadDefault, loadLocal } from './avatar.js'
import { $, bindHud, notice } from './hud.js'
import { LiveSync } from './liveSync.js'

async function start() {
  const stage = createStage($('stage'))
  const { renderer, camera } = stage
  const controller = new CharacterController(stage)
  let resolution = 1
  let live = false
  function resize() {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    // Reserve GPU time for pose inference on high-DPI displays.
    const area = live ? 980000 : 2100000
    const dpr = Math.min(devicePixelRatio, 1.6, Math.sqrt(area / (innerWidth * innerHeight)))
    renderer.setPixelRatio(dpr * resolution)
    renderer.setSize(innerWidth, innerHeight, false)
  }
  resize()
  window.addEventListener('resize', () => {
    const portrait = camera.aspect < .8
    resize()
    if (portrait !== (camera.aspect < .8)) controller.resetView()
  })
  const original = await loadDefault()
  let current = original
  const updateGizmo = bindHud(controller, (color, first) => {
    current.appearance.color(first && current !== original ? '#ffffff' : color)
    drawPortrait(current, stage, $('portrait'))
  })
  const sync = new LiveSync(controller)
  function select(avatar, format) {
    const old = current
    current = avatar
    controller.setAvatar(avatar)
    sync.setAvatar(avatar)
    avatar.overlay.visible = $('skeleton').getAttribute('aria-pressed') === 'true'
    $('model-name').textContent = avatar.name
    $('model-name').title = avatar.name
    $('model-type').textContent = 'Humanoid · ' + format
    $('default-model').hidden = avatar === original
    $('swatches').firstElementChild.click()
    if (old !== avatar && old !== original) old.dispose()
  }
  select(original, 'GLB')
  $('default-model').onclick = () => select(original, 'GLB')
  $('upload').onclick = () => $('files').click()
  $('files').onchange = async event => {
    const files = [...event.target.files]
    if (!files.length) return
    $('upload').disabled = true
    try {
      const avatar = await loadLocal(files, original)
      select(avatar, files.some(f => /\.glb$/i.test(f.name)) ? 'GLB' : 'glTF')
      notice('Đã tải ' + avatar.name + '.')
    } catch (error) { notice(error.message, true) }
    finally { $('upload').disabled = false; event.target.value = '' }
  }
  let last = performance.now(), fpsTime = last, frames = 0, slow = 0, fast = 0
  function render(now) {
    const dt = Math.min(.05, Math.max(0, (now - last) / 1000))
    if (live !== controller.live) {
      live = controller.live
      resolution = 1
      slow = fast = frames = 0
      fpsTime = now
      resize()
    }
    last = now
    controller.update(dt, sync.retargeter)
    updateGizmo()
    stage.render(controller.position, current.rig.root.position)
    frames++
    if (now - fpsTime >= 1000) {
      const fps = Math.round(frames * 1000 / (now - fpsTime))
      $('fps').textContent = fps
      if (!document.hidden && now - fpsTime < 1450) {
        slow = fps < 54 || (live && sync.latency > 49) ? slow + 1 : 0
        fast = fps >= 59 && (!live || sync.latency < 36) ? fast + 1 : 0
        if ((slow >= 3 && resolution > .7) || (fast >= 8 && resolution < 1)) {
          resolution = Math.max(.7, Math.min(1, resolution + (slow ? -.1 : .05)))
          resize()
          slow = fast = 0
        }
      }
      frames = 0
      fpsTime = now
    }
    requestAnimationFrame(render)
  }
  // The first draw can include shader compilation. Start measuring after it.
  render(last)
  last = fpsTime = performance.now()
  frames = 0
  $('loading').hidden = true
}

start().catch(error => {
  console.error(error)
  $('loading').querySelector('.spinner').hidden = true
  $('loading').querySelector('span').textContent = 'Không thể khởi tạo sân tập. Hãy kiểm tra WebGL 2 và tải lại trang.'
})
