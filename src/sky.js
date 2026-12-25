import * as THREE from 'three'
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js'

// Everything in the distant sky moves with the camera, independently of the arena.
export function makeSky() {
  const sky = new THREE.Group()
  const random = { random: () => THREE.MathUtils.seededRandom() }
  THREE.MathUtils.seededRandom(710)
  const noise = new SimplexNoise(random)
  const dome = new THREE.Mesh(new THREE.SphereGeometry(180, 48, 32), new THREE.ShaderMaterial({
    depthWrite: false,
    side: THREE.BackSide,
    vertexShader: `varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `varying vec3 direction;
      void main() {
        vec3 ray = normalize(direction);
        float elevation = max(0.0, ray.y + 0.045);
        float glow = exp(-elevation * 9.0);
        vec3 base = mix(vec3(.024,.044,.106), vec3(.115,.216,.390), exp(-elevation * 4.5));
        vec3 haze = mix(vec3(.375,.477,.8), vec3(.32,.725,.87), .5+.5*sin(ray.x*7.0+1.1));
        vec3 color = mix(base,haze,glow);
        vec3 planet = normalize(vec3(.222, .140, -1.));
        vec2 p = (ray.xy-planet.xy) / .052;
        float r = length(p);
        if (ray.z < 0. && r < 5.) {
          float aa = max(.007, fwidth(r));
          vec3 normal = vec3(p, sqrt(max(0., 1.-r*r)));
          float light = smoothstep(-0.035, .82, dot(normal,normalize(vec3(-.91,.48,-.40))));
          vec3 moon = color*.89 + vec3(.42,.55,.61) * (light*.86 + .18*pow(min(r,1.),14.));
          color = mix(color,moon,1.-smoothstep(1.-aa,1.+aa,r));
          color += vec3(.115,.204,.34)*exp(-abs(r-1.)*1.65)*.22;
        }
        // A small dither keeps the twilight gradient smooth even on 8-bit screens.
        float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
        gl_FragColor = vec4(color + (grain-.5)/255.,1.);
      }`,
  }))
  dome.renderOrder = -10
  sky.add(dome)

  const stars = [], colors = []
  for (let i = 0; i < 6400; ++i) {
    const a = random.random() * Math.PI * 2
    const h = .032 + random.random() * 1.08
    const point = new THREE.Vector3(Math.sin(a), h, -Math.cos(a)).normalize()
    if (point.distanceTo(new THREE.Vector3(.222, .14, -1).normalize()) < .053) continue
    stars.push(...point.multiplyScalar(142).toArray())
    const intensity = (.24 + random.random() ** 4 * .76) * Math.min(h * 8, 1)
    colors.push(intensity * .68, intensity * .83, intensity)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(stars, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  const field = new THREE.Points(geo, new THREE.PointsMaterial({
    size: 1.5, sizeAttenuation: false, vertexColors: true, transparent: true,
    opacity: .66, fog: false, blending: THREE.AdditiveBlending, depthWrite: false,
  }))
  field.renderOrder = -9
  sky.add(field)

  // Three staggered silhouettes, each with a ridged, faceted rock face.
  for (let layer = 0; layer < 3; ++layer) {
    const positions = [], indices = [], shades = []
    const segments = 720, rows = 11, radius = 112 - layer * 24
    const dark = new THREE.Color([0x385278, 0x223c60, 0x152944][layer])
    const lit = new THREE.Color([0x96aecb, 0x6386aa, 0x41678a][layer])
    const mist = new THREE.Color(0x5779a0)
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      for (let i = 0; i <= segments; i++) {
        const a = i / segments * Math.PI * 2 + (j % 2) * Math.PI / segments
        const u = Math.sin(a), v = Math.cos(a)
        const ridge = (f, offset) => noise.noise(u * f + offset, v * f + layer * 14)
        const height = .038 + .045 * ridge(4.7, 0) + .023 * ridge(12, 4) + .012 * ridge(31, 8) + .006 * ridge(69, 3)
        const valley = THREE.MathUtils.smoothstep(1 - v, .002, .047)
        const rough = ridge(20, t * 2) * .022 + ridge(59, t * 4) * .011
        const y = height * (.46 + valley * .87) - .034 * layer - t * .225 + rough * Math.sin(t * Math.PI)
        const r = radius * (1 - .19 * t + rough * .46)
        positions.push(u * r, y * r, -v * r)
        const light = THREE.MathUtils.clamp(.35 + ridge(17, t * 1.4) * .39 + ridge(55, t * 4) * .18 - t, 0, 1)
        const shade = dark.clone().lerp(lit, light).lerp(mist, THREE.MathUtils.smoothstep(-y, -.02, .15) * .45)
        shades.push(...shade.toArray())
        if (i && j) {
          const k = j * (segments + 1) + i
          indices.push(k - segments - 2, k - 1, k, k, k - segments - 1, k - segments - 2)
        }
      }
    }
    const mountain = new THREE.BufferGeometry()
    mountain.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    mountain.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3))
    mountain.setIndex(indices)
    const mesh = new THREE.Mesh(mountain, new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide, vertexColors: true, fog: false,
    }))
    mesh.renderOrder = -8 + layer
    sky.add(mesh)
  }
  return sky
}
