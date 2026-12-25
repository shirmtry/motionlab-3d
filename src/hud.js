import * as THREE from 'three'
import {
  createIcons, Activity, ArrowUpFromLine, Camera, ChevronDown, CircleHelp, Focus, Grid3x3,
  Keyboard, Maximize, Minimize, Mouse, MoveHorizontal, PersonStanding, RotateCcw, Scan,
  ScanFace, Upload, UserRound, Video, VideoOff, X,
} from 'lucide'

export const $ = id => document.getElementById(id)
let noticeTimer
export function notice(message, error = false) {
  const toast = $('toast')
  clearTimeout(noticeTimer)
  toast.textContent = message
  toast.dataset.error = error
  toast.hidden = false
  noticeTimer = setTimeout(() => { toast.hidden = true }, error ? 6200 : 3300)
}

export function togglePanel(button, open) {
  button.setAttribute('aria-expanded', open)
  $(button.getAttribute('aria-controls')).hidden = !open
}

function bindPanels() {
  const panels = document.querySelectorAll('.panel-title')
  const compact = matchMedia('(max-width: 810px), (max-height: 555px)')
  const arrange = () => panels.forEach(button => togglePanel(button, !compact.matches))
  arrange()
  compact.addEventListener('change', arrange)
  for (const button of panels) button.onclick = () => {
    const opening = button.getAttribute('aria-expanded') !== 'true'
    if (compact.matches) arrange()
    togglePanel(button, opening)
  }
  $('stage').addEventListener('pointerdown', () => { if (compact.matches) arrange() })
  for (const close of document.querySelectorAll('.close')) close.onclick = () => close.closest('dialog').close()
  $('help').onclick = () => $('help-dialog').showModal()
  $('fullscreen').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch { notice('Trình duyệt không hỗ trợ chế độ toàn màn hình.', true) }
  }
  if (!document.fullscreenEnabled) $('fullscreen').hidden = true
  // Pointer clicks should not capture movement shortcuts after changing a setting.
  document.addEventListener('click', event => {
    if (event.detail && event.target.closest('button')) event.target.closest('button').blur()
  })
  $('smoothing').onpointerup = () => $('smoothing').blur()
}

function bindJoystick(controller) {
  const pad = $('joystick')
  const move = event => {
    if (!pad.hasPointerCapture(event.pointerId)) return
    const b = pad.getBoundingClientRect(), r = b.width * .32
    controller.joystick.set((event.clientX - b.left - b.width / 2) / r, (event.clientY - b.top - b.height / 2) / r).clampLength(0, 1)
    pad.firstElementChild.style.transform = 'translate(' + controller.joystick.x * r + 'px, ' + controller.joystick.y * r + 'px)'
  }
  pad.onpointerdown = event => { pad.setPointerCapture(event.pointerId); move(event) }
  pad.onpointermove = move
  pad.onlostpointercapture = () => {
    controller.joystick.set(0, 0)
    pad.firstElementChild.style.transform = ''
  }
  $('jump').onpointerdown = () => controller.press('Space', true)
  $('jump').onpointerup = $('jump').onpointercancel = () => controller.press('Space', false)
}

function makeGizmo(controller) {
  const { camera } = controller.stage
  const colors = ['#ff8190', '#66e7bd', '#71abff']
  const buttons = [...$('gizmo').querySelectorAll('button')]
  const groups = [...$('gizmo').querySelectorAll('g')]
  const q = new THREE.Quaternion(), last = new THREE.Quaternion(0, 0, 0, 0)
  const axis = new THREE.Vector3()
  buttons.forEach((button, i) => {
    button.style.background = colors[i]
    button.onclick = () => controller.resetView(button.dataset.view)
    groups[i].innerHTML = '<path stroke="' + colors[i] + '" stroke-width="2"/><circle r="3" fill="' + colors[i] + '"/>'
  })
  return () => {
    if (last.equals(camera.quaternion)) return
    last.copy(camera.quaternion)
    q.copy(last).invert()
    buttons.forEach((button, i) => {
      axis.set(0, 0, 0).setComponent(i, 1).applyQuaternion(q)
      const x = axis.x * 39, y = -axis.y * 39
      const d = Math.hypot(x, y)
      const dx = d < 20 ? -19 : x, dy = d < 20 ? 21 : y
      button.style.left = 56 + dx + 'px'
      button.style.top = 56 + dy + 'px'
      groups[i].firstChild.setAttribute('d', 'M' + (56 - dx * .6) + ' ' + (56 - dy * .6) + ' L' + (56 + dx) + ' ' + (56 + dy))
      groups[i].lastChild.setAttribute('cx', 56 - dx * .6)
      groups[i].lastChild.setAttribute('cy', 56 - dy * .6)
    })
  }
}

export function bindHud(controller, onColor) {
  createIcons({ icons: { Activity, ArrowUpFromLine, Camera, ChevronDown, CircleHelp, Focus, Grid3x3,
    Keyboard, Maximize, Minimize, Mouse, MoveHorizontal, PersonStanding, RotateCcw, Scan,
    ScanFace, Upload, UserRound, Video, VideoOff, X } })
  bindPanels()
  bindJoystick(controller)
  const { stage } = controller
  const colors = { 'Trắng': '#e4edf7', 'Xanh ngọc': '#39e1d5', 'Xanh lam': '#5491ff', 'Tím': '#ab83fa', 'Cam': '#ff875c', 'Than chì': '#45536b' }
  for (const [label, color] of Object.entries(colors)) {
    const b = document.createElement('button')
    b.className = 'swatch'
    b.style.setProperty('--swatch', color)
    b.title = label
    b.setAttribute('aria-label', label)
    b.setAttribute('aria-pressed', label === 'Trắng')
    b.onclick = () => {
      for (const btn of $('swatches').children) btn.setAttribute('aria-pressed', btn === b)
      onColor(color, label === 'Trắng')
    }
    $('swatches').append(b)
  }
  $('home').onclick = () => controller.resetPosition()
  $('recenter').onclick = () => controller.resetView()
  $('grid').onclick = () => {
    stage.grid.visible = !stage.grid.visible
    $('grid').setAttribute('aria-pressed', stage.grid.visible)
  }
  $('skeleton').onclick = () => {
    const overlay = controller.avatar.overlay
    overlay.visible = !overlay.visible
    $('skeleton').setAttribute('aria-pressed', overlay.visible)
  }
  $('capture').onclick = () => {
    stage.render(controller.position, controller.avatar.rig.root.position)
    $('stage').toBlob(blob => {
      if (!blob) return notice('Không thể chụp ảnh 3D.', true)
      const link = document.createElement('a')
      link.download = 'MotionLab-' + Date.now() + '.png'
      link.href = URL.createObjectURL(blob)
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1500)
    })
  }
  return makeGizmo(controller)
}
