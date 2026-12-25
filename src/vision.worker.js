import { FaceLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'

// Each worker owns one graph. Neither inference nor initialization runs in the
// Three.js animation loop. An explicitly local fileset avoids any CDN request.
let detector, kind
async function init(message) {
  kind = message.kind
  // TFLite writes informational startup messages to stderr, even on success.
  self.Module = {
    printErr: line => line.startsWith('INFO:') ? console.info(line) : console.error(line),
  }
  const files = { wasmLoaderPath, wasmBinaryPath }
  const canvas = new OffscreenCanvas(1, 1)
  canvas.getContext('webgl2', { antialias: false, desynchronized: true, depth: false })
  const options = {
    canvas,
    baseOptions: { modelAssetPath: message.model, delegate: message.delegate },
    runningMode: 'VIDEO', minTrackingConfidence: .5,
  }
  if (kind === 'pose') {
    detector = await PoseLandmarker.createFromOptions(files, {
      ...options, numPoses: 1, minPoseDetectionConfidence: .52,
      minPosePresenceConfidence: .5, outputSegmentationMasks: false,
    })
  } else {
    detector = await FaceLandmarker.createFromOptions(files, {
      ...options, numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
    })
  }
  self.postMessage({ ready: true })
}

function detect({ frame, time, crop }) {
  const result = detector.detectForVideo(frame, time)
  try {
    if (kind === 'pose') {
      self.postMessage({ time, landmarks: result.landmarks[0], world: result.worldLandmarks[0] })
    } else {
      const matrix = result.facialTransformationMatrixes[0]?.data
      const blend = {}
      for (const item of result.faceBlendshapes[0]?.categories ?? []) blend[item.categoryName] = item.score
      const face = result.faceLandmarks[0]
      // Only the face outline, mouth and eyes need to cross the worker boundary.
      const lines = face && [
        [10, 284, 454, 365, 152, 136, 234, 54, 10],
        [33, 159, 133, 145, 33], [362, 386, 263, 374, 362], [61, 0, 291, 17, 61],
      ].map(ids => ids.map(i => [crop.x + face[i].x * crop.w, crop.y + face[i].y * crop.h]))
      self.postMessage({ time, matrix, blend, lines })
    }
  } finally { result.close?.() }
}

self.onmessage = async ({ data }) => {
  try {
    if (data.model) await init(data)
    else detect(data)
  } catch (err) { self.postMessage({ error: err.message || String(err) }) }
  finally { data.frame?.close() }
}
