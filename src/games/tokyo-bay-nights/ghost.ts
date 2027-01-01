import * as THREE from 'three/webgpu'
import { mix, normalView, positionViewDirection, uniform } from 'three/tsl'
import { STEP, clamp } from './core'
import type { Path } from './highway'
import { FIELDS, GAP, unpack } from './tape'
import { SPECS, geometry, wheelSpots, type Spec } from './vehicle'

/** A recorded lap to race against. */
export interface Rival {
  name: string
  time: number
  car: string
  tape: string
  track: string
}

const a = new THREE.Quaternion()
const b = new THREE.Quaternion()
const was = new THREE.Vector3()

/** The see-through car that replays a rival's lap. Nothing can touch it. */
export class Ghost {
  pos = new THREE.Vector3()
  active = false
  private group = new THREE.Group()
  private body: THREE.Mesh[] = []
  private wheels: THREE.Mesh[] = []
  private fade = uniform(1)
  private samples = new Float32Array()
  /** Metres covered at each sample. */
  private covered: number[] = []
  private mark = 0
  private time = 0
  private now = 0
  private radius = 0.3

  constructor(scene: THREE.Scene) {
    const mat = new THREE.MeshBasicNodeMaterial({ color: '#8fe6ff', transparent: true })
    const edge = normalView.dot(positionViewDirection).abs().oneMinus()
    mat.opacityNode = mix(0.16, 0.9, edge.pow(1.4)).mul(this.fade) as any
    const add = () => {
      const m = new THREE.Mesh(undefined, mat)
      this.group.add(m)
      return m
    }
    this.body = [add(), add(), add(), add(), add()]
    this.wheels = [add(), add(), add(), add()]
    this.wear(SPECS.coupe)
    this.group.visible = false
    scene.add(this.group)
  }

  private wear(s: Spec) {
    const g = geometry(s)
    ;[g.paint, g.trim, g.head, g.tail, g.fork].forEach((part, i) => {
      this.body[i].visible = !!part
      if (part) this.body[i].geometry = part
    })
    const spots = wheelSpots(s)
    this.wheels.forEach((w, i) => {
      w.visible = i < spots.length
      if (!w.visible) return
      w.geometry = g.wheel
      w.position.set(spots[i].x, s.r, spots[i].z)
      w.rotation.set(0, 0, 0)
    })
    this.radius = s.r
  }

  /** Returns false when the recording cannot be read. */
  load(r: Rival, loop: Path) {
    const samples = unpack(r.tape)
    const spec = Object.values(SPECS).find((s) => s.name === r.car)
    if (!samples || samples.length < FIELDS * 2 || !spec) return false
    this.samples = samples
    this.time = r.time
    this.wear(spec)
    let s = 0
    let total = 0
    this.covered = []
    for (let i = 0; i < samples.length; i += FIELDS) {
      const at = loop.locate(samples[i], samples[i + 2]).s
      if (i) total += loop.span(s, at)
      s = at
      this.covered.push(total)
    }
    this.mark = this.now = 0
    this.active = true
    return true
  }

  hide() {
    this.active = this.group.visible = false
  }

  at(t: number) {
    this.now = t
  }

  /** When the ghost had covered this many metres. Asked with a distance that grows over the lap. */
  timeAt(metres: number) {
    const c = this.covered
    while (this.mark < c.length - 2 && c[this.mark + 1] < metres) this.mark++
    const i = this.mark
    const t = clamp((metres - c[i]) / (c[i + 1] - c[i] || 1), 0, 1)
    return Math.min(i * GAP + t * this.span(i), this.time)
  }

  private span(i: number) {
    return i === this.covered.length - 2 ? Math.max(0.001, this.time - i * GAP) : GAP
  }

  render(alpha: number, mine: THREE.Vector3, eye: THREE.Vector3) {
    if (!this.active) return
    const t = Math.max(0, this.now - STEP * (1 - alpha))
    this.group.visible = t < this.time
    if (!this.group.visible) return
    const n = this.covered.length
    const i = Math.min(Math.floor(t / GAP), n - 2)
    const k = clamp((t - i * GAP) / this.span(i), 0, 1)
    const at = (j: number, f: number) => this.samples[clamp(j, 0, n - 1) * FIELDS + f]
    was.copy(this.pos)
    // Catmull-Rom, so that bends stay round between samples.
    const curve = (f: number) => {
      const [p, q, r, s] = [at(i - 1, f), at(i, f), at(i + 1, f), at(i + 2, f)]
      return q + 0.5 * k * (r - p + k * (2 * p - 5 * q + 4 * r - s + k * (3 * (q - r) + s - p)))
    }
    this.pos.set(curve(0), curve(1), curve(2))
    a.set(at(i, 3), at(i, 4), at(i, 5), at(i, 6))
    b.set(at(i + 1, 3), at(i + 1, 4), at(i + 1, 5), at(i + 1, 6))
    this.group.position.copy(this.pos)
    this.group.quaternion.slerpQuaternions(a, b, k).normalize()
    const spin = this.pos.distanceTo(was) / this.radius
    for (const w of this.wheels) w.rotation.x += spin
    // It starts inside the player's car, so it clears away from that and from the camera.
    this.fade.value = Math.min(
      clamp((this.pos.distanceTo(mine) - 1.5) / 3.5, 0, 1),
      clamp((this.pos.distanceTo(eye) - 3) / 4, 0, 1),
    )
  }
}
