import * as THREE from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  clamp as tclamp,
  dot,
  float,
  floor,
  fract,
  hash,
  mix,
  mx_fractal_noise_float,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  reflect,
  sin,
  smoothstep,
  step,
  time,
  uniform,
  vec2,
  vec3,
} from 'three/tsl'
import { clamp, WATER_Y, type V3 } from './core'

type Key = { h: number; top: string; hor: string; sun: string; sunI: number; amb: number; night: number }
const KEYS: Key[] = [
  { h: 0, top: '#07101f', hor: '#16283a', sun: '#a9c4ea', sunI: 1.7, amb: 1.55, night: 1 },
  { h: 5, top: '#101d33', hor: '#38465a', sun: '#8fb2d9', sunI: 1.5, amb: 1.5, night: 1 },
  { h: 6.5, top: '#3f6f94', hor: '#f0b48a', sun: '#ffb27a', sunI: 2.0, amb: 0.8, night: 0.35 },
  { h: 9, top: '#2f82b5', hor: '#c4dfe2', sun: '#fff0d6', sunI: 3.3, amb: 1.1, night: 0 },
  { h: 15, top: '#2c7fb0', hor: '#cfe2dc', sun: '#ffeccb', sunI: 3.4, amb: 1.1, night: 0 },
  { h: 17.8, top: '#3c7496', hor: '#f6c48c', sun: '#ffc27d', sunI: 3.1, amb: 0.95, night: 0.05 },
  { h: 19.2, top: '#28496a', hor: '#e58a5c', sun: '#ff8f52', sunI: 1.9, amb: 1.4, night: 0.6 },
  { h: 20.6, top: '#0c1a2f', hor: '#24384c', sun: '#a9c4ea', sunI: 1.6, amb: 1.55, night: 1 },
  { h: 24, top: '#07101f', hor: '#16283a', sun: '#a9c4ea', sunI: 1.7, amb: 1.55, night: 1 },
]

export const uNight = uniform(0)
export const uWet = uniform(0)
const uRain = uniform(0)
export const uTop = uniform(new THREE.Color())
export const uHor = uniform(new THREE.Color())
export const uSun = uniform(new THREE.Color())
export const uSunDir = uniform(new THREE.Vector3(0, 1, 0))

export class Environment {
  hour = 19.3
  night = 0
  sun = new THREE.DirectionalLight('#fff', 3)
  private hemi = new THREE.HemisphereLight('#bcd6e6', '#8a7a62', 1)
  private fog = new THREE.Fog('#ccc', 140, 720)
  private sky: THREE.Mesh
  /** How hard it is raining and how wet the roads are, both 0 to 1. */
  rain = 0
  wet = 0
  /** A job or photo mode can fix the weather; null leaves it to change by itself. */
  forced: number | null = null
  /** The player is in a room, where neither the sun nor the rain comes in. */
  indoors = false
  private falling = false
  private spell = 420
  private drops: THREE.LineSegments
  private a = new THREE.Color()
  private b = new THREE.Color()

  constructor(private scene: THREE.Scene) {
    scene.fog = this.fog
    scene.add(this.hemi, this.sun, this.sun.target)
    this.sun.castShadow = true
    const cam = this.sun.shadow.camera
    cam.left = cam.bottom = -85
    cam.right = cam.top = 85
    cam.near = 10
    cam.far = 420
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.12

    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false })
    const d: any = normalize(positionLocal)
    const up = tclamp(d.y, 0, 1)
    const grad = mix(uHor, uTop, pow(up, 0.55))
    const s = tclamp(dot(d, uSunDir), 0, 1)
    const halo = pow(s, 9).mul(0.35).add(pow(s, 900).mul(5))
    const cuv: any = vec2(d.x, d.z).div(up.add(0.14)).mul(1.4).add(time.mul(0.004))
    const cloud: any = smoothstep(0.05, 0.6, (mx_fractal_noise_float as any)(vec3(cuv, 0), 4)).mul(
      smoothstep(0.03, 0.3, up),
    )
    const cell: any = d.mul(190)
    const id: any = floor(cell)
    const star: any = step(0.9975, hash(id.x.add(500).add(id.y.add(500).mul(1009)).add(id.z.add(500).mul(9176)))).mul(
      float(1).sub(smoothstep(0.05, 0.35, fract(cell).sub(0.5).length())),
    )
    mat.colorNode = grad
      .add(uSun.mul(halo))
      .add(
        mix(uSun, vec3(1), 0.4)
          .mul(cloud)
          .mul(float(0.42).sub(uNight.mul(0.38))),
      )
      .add(vec3(star).mul(uNight).mul(up)) as any
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 20), mat)
    this.sky.frustumCulled = false
    this.sky.renderOrder = -10
    scene.add(this.sky)

    const wm = new THREE.MeshBasicNodeMaterial()
    const p: any = positionWorld.xz
    const w1 = sin(p.x.mul(0.22).add(p.y.mul(0.13)).add(time.mul(1.1)))
    const w2 = sin(p.x.mul(-0.31).add(p.y.mul(0.42)).add(time.mul(1.6)))
    const w3: any = (mx_fractal_noise_float as any)(vec3(p.mul(0.35), time.mul(0.35)), 3)
    const n: any = normalize(vec3(w1.mul(0.05).add(w3.mul(0.17)), 1, w2.mul(0.05).add(w3.mul(0.13))))
    const view: any = normalize(cameraPosition.sub(positionWorld))
    const fres = pow(float(1).sub(tclamp(dot(view, n), 0, 1)), 4)
    const spec = pow(tclamp(dot(reflect(uSunDir.negate(), n), view), 0, 1), 140)
    const deep = mix(vec3(0.02, 0.17, 0.2), vec3(0.008, 0.03, 0.05), uNight)
    wm.colorNode = mix(deep.add(w3.mul(0.02)), uHor, tclamp(fres, 0, 0.85)).add(uSun.mul(spec).mul(1.6)) as any
    const water = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), wm)
    water.position.y = WATER_Y
    scene.add(water)

    const N = 5200
    const base = new Float32Array(N * 6)
    const tip = new Float32Array(N * 2)
    for (let i = 0; i < N; i++) {
      const at = [Math.random(), Math.random(), Math.random()]
      base.set([...at, ...at], i * 6)
      tip[i * 2 + 1] = 1
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(base, 3))
    g.setAttribute('tip', new THREE.BufferAttribute(tip, 1))
    const rm = new THREE.LineBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
    const o: any = positionLocal
    const t: any = attribute('tip', 'float')
    const size = vec3(46, 24, 46)
    const fall: any = vec3(o.x.mul(46).add(time.mul(3)), o.y.mul(24).sub(time.mul(26)), o.z.mul(46))
    const wrapped: any = fract(fall.sub(cameraPosition).div(size)).sub(0.5).mul(size).add(cameraPosition)
    rm.positionNode = wrapped.add(vec3(-0.09, 0.8, 0).mul(t)) as any
    rm.colorNode = mix(vec3(0.62, 0.72, 0.78), vec3(0.75, 0.85, 1), uNight) as any
    rm.opacityNode = uRain.mul(0.34) as any
    this.drops = new THREE.LineSegments(g, rm)
    this.drops.frustumCulled = false
    scene.add(this.drops)
  }

  /** Starts or stops the rain. Returns null while a job has hold of the weather. */
  shower() {
    if (this.forced !== null) return null
    this.falling = !this.falling
    this.spell = this.falling ? 120 : 480
    return this.falling
  }

  private weather(dt: number) {
    if ((this.spell -= dt) <= 0) {
      this.falling = !this.falling
      this.spell = this.falling ? 40 + Math.random() * 35 : 480 + Math.random() * 420
    }
    const want = this.forced ?? (this.falling ? 1 : 0)
    this.rain += clamp(want - this.rain, -dt / 6, dt / 6)
    this.wet += clamp((this.rain > 0.3 ? 1 : 0) - this.wet, -dt / 22, dt / 10)
    uRain.value = this.rain
    uWet.value = this.wet
    this.drops.visible = this.rain > 0.01
  }

  update(dt: number, focus: V3, camera: THREE.Camera) {
    this.hour = (this.hour + dt / (this.night > 0.5 ? 60 : 30)) % 24
    this.weather(dt)
    let i = 0
    while (KEYS[i + 1].h < this.hour) i++
    const k = KEYS[i],
      m = KEYS[i + 1]
    const t = clamp((this.hour - k.h) / (m.h - k.h), 0, 1)
    const mixc = (x: string, y: string) => this.a.set(x).lerp(this.b.set(y), t)
    uTop.value.copy(mixc(k.top, m.top))
    uHor.value.copy(mixc(k.hor, m.hor))
    const grey = this.a.set('#59666e').multiplyScalar(1 - (k.night + (m.night - k.night) * t) * 0.72)
    uTop.value.lerp(grey, this.rain * 0.75)
    uHor.value.lerp(grey, this.rain * 0.6)
    this.fog.color.copy(uHor.value)
    this.fog.near = 140 - this.rain * 90
    this.fog.far = 720 - this.rain * 260
    this.hemi.color.copy(uTop.value).lerp(uHor.value, 0.6)
    uSun.value.copy(mixc(k.sun, m.sun))
    this.sun.color.copy(uSun.value)
    this.sun.intensity = (k.sunI + (m.sunI - k.sunI) * t) * (1 - this.rain * 0.5)
    this.night = k.night + (m.night - k.night) * t
    uNight.value = this.night
    this.hemi.intensity = (k.amb + (m.amb - k.amb) * t) * 1.5
    this.scene.environmentIntensity = 0.38 + 0.32 * (1 - this.night)

    const day = this.hour > 5.8 && this.hour < 19.9
    const f = day ? (this.hour - 5.8) / 14.1 : ((this.hour + 24 - 19.9) % 24) / 9.9
    const ang = f * Math.PI
    uSunDir.value.set(Math.cos(ang) * -1, Math.max(0.16, Math.sin(ang) * 0.95), 0.42).normalize()
    if (day) uSunDir.value.x *= -1
    uSunDir.value.x *= -1
    uSunDir.value.normalize()

    const g = 170 / 2048
    const fx = Math.round(focus.x / g) * g,
      fz = Math.round(focus.z / g) * g
    this.sun.target.position.set(fx, 0, fz)
    this.sun.position.copy(uSunDir.value).multiplyScalar(200).add(this.sun.target.position)
    this.sky.position.copy(camera.position)
    if (!this.indoors) return
    this.sun.intensity = 0
    this.hemi.color.set('#fff0dc')
    this.hemi.intensity = 0.9
    this.drops.visible = false
  }
}
