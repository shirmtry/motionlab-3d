import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'

// Ship the notices for the exact installed versions alongside the static site.
function thirdPartyNotices() {
  const read = path => readFileSync('node_modules/' + path, 'utf8')
  const three = read('three/LICENSE')
  return [
    'Nova.glb — CC0 1.0 Universal — https://creativecommons.org/publicdomain/zero/1.0/',
    'Three.js', three,
    'meshoptimizer', three.replace(/^Copyright.*$/m, read('three/examples/jsm/libs/meshopt_decoder.module.js').split('\n')[1].replace(/^\/\/ /, '')),
    'Lucide / Feather', read('lucide/LICENSE'),
    'Inter', read('@fontsource-variable/inter/LICENSE'),
    'Google Draco / Google MediaPipe Tasks Vision / Pose Landmarker Lite / Face Landmarker',
    read('@mediapipe/tasks-vision/LICENSE'), read('@mediapipe/tasks-vision/NOTICE'),
  ].join('\n\n')
}

export default defineConfig({
  plugins: [{
    name: 'third-party-notices',
    configureServer(server) {
      server.middlewares.use('/notices.txt', (_, res) => {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end(thirdPartyNotices())
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'notices.txt', source: thirdPartyNotices() })
    },
  }],
  optimizeDeps: { include: ['@mediapipe/tasks-vision'] },
  worker: { format: 'es' },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            { name: 'three-core', test: /three[.]core[.]js$/ },
            { name: 'three-webgl', test: /three[.]module[.]js$/ },
            { name: 'three-addons', test: /three[\\/]examples/ },
          ],
        },
      },
    },
  },
})
