import * as THREE from 'three/webgpu'
import { attribute, float, smoothstep, vec3 } from 'three/tsl'
import {
  LAYER,
  Physics,
  RAPIER,
  STEP,
  clamp,
  dist2,
  groundY,
  groups,
  nodeAt,
  pick,
  rand,
  seabedY,
  wrapAngle,
} from './core'
import { uNight } from './environment'
import type { Game } from './game'
import { Batch, board } from './geo'
import type { Corner } from './tracks'
import { SPECS, TRAFFIC_MIX, fast, type Vehicle } from './vehicle'

export interface Spot {
  x: number
  y: number
  z: number
  tx: number
  tz: number
  bend: number
}
const DECK = 11
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
const deckY = (z: number) => DECK + 6 * smooth(372, 450, z)

/** A road centre line: straights joined by arcs, resampled at even spacing. */
export class Path {
  spots: Spot[] = []
  length = 0
  gap = 5

  constructor(
    corners: Corner[],
    public closed: boolean,
    public half: number,
    height: (spot: { x: number; z: number }, s: number, length: number) => number,
  ) {
    const raw: [number, number][] = []
    const n = corners.length
    corners.forEach(([x, z, r], i) => {
      const a = corners[(i + n - 1) % n]
      const b = corners[(i + 1) % n]
      if (!closed && (i === 0 || i === n - 1)) return raw.push([x, z])
      const la = Math.hypot(x - a[0], z - a[1])
      const lb = Math.hypot(b[0] - x, b[1] - z)
      const [ix, iz, ox, oz] = [(x - a[0]) / la, (z - a[1]) / la, (b[0] - x) / lb, (b[1] - z) / lb]
      const turn = Math.atan2(ix * oz - iz * ox, ix * ox + iz * oz)
      const cut = r * Math.tan(Math.abs(turn) / 2)
      const side = Math.sign(turn)
      const cx = x - ix * cut - iz * side * r
      const cz = z - iz * cut + ix * side * r
      const from = Math.atan2(z - iz * cut - cz, x - ix * cut - cx)
      for (let k = 0; k <= 32; k++) {
        const t = from + (turn * k) / 32
        raw.push([cx + Math.cos(t) * r, cz + Math.sin(t) * r])
      }
    })
    if (closed) raw.push(raw[0])
    const at = [0]
    for (let i = 1; i < raw.length; i++)
      at.push(at[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]))
    this.length = at[at.length - 1]
    const count = Math.round(this.length / this.gap)
    this.gap = this.length / count
    let j = 0
    for (let i = 0; i < count + (closed ? 0 : 1); i++) {
      const s = i * this.gap
      while (j < raw.length - 2 && at[j + 1] <= s) j++
      const t = clamp((s - at[j]) / (at[j + 1] - at[j] || 1), 0, 1)
      const x = raw[j][0] + (raw[j + 1][0] - raw[j][0]) * t
      const z = raw[j][1] + (raw[j + 1][1] - raw[j][1]) * t
      this.spots.push({ x, y: height({ x, z }, s, this.length), z, tx: 0, tz: 1, bend: 0 })
    }
    this.spots.forEach((p, i) => {
      const a = this.spot(i - 1)
      const b = this.spot(i + 1)
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1
      p.tx = (b.x - a.x) / l
      p.tz = (b.z - a.z) / l
    })
    this.spots.forEach((p, i) => {
      const a = this.spot(i - 1)
      const b = this.spot(i + 1)
      p.bend = wrapAngle(Math.atan2(b.tx, b.tz) - Math.atan2(a.tx, a.tz)) / (2 * this.gap)
    })
  }

  spot(i: number) {
    const n = this.spots.length
    return this.spots[this.closed ? ((i % n) + n) % n : clamp(i, 0, n - 1)]
  }

  /** Point at distance s along the road, shifted to the left by off. */
  at(s: number, off = 0) {
    const f = s / this.gap
    const i = Math.floor(f)
    const t = f - i
    const a = this.spot(i)
    const b = this.spot(i + 1)
    const tx = a.tx + (b.tx - a.tx) * t
    const tz = a.tz + (b.tz - a.tz) * t
    return {
      x: a.x + (b.x - a.x) * t + tz * off,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t - tx * off,
      yaw: Math.atan2(tx, tz),
      bend: Math.max(Math.abs(a.bend), Math.abs(b.bend)),
    }
  }

  locate(x: number, z: number) {
    let best = 0
    let d = Infinity
    this.spots.forEach((p, i) => {
      const k = (p.x - x) ** 2 + (p.z - z) ** 2
      if (k < d) {
        d = k
        best = i
      }
    })
    const p = this.spots[best]
    return { s: best * this.gap + (x - p.x) * p.tx + (z - p.z) * p.tz, away: Math.sqrt(d), y: p.y }
  }

  /** Signed distance from a to b along the road, the short way round on a loop. */
  span(a: number, b: number) {
    if (!this.closed) return b - a
    const l = this.length
    return ((((b - a + l / 2) % l) + l) % l) - l / 2
  }
}

const LANES = [-4.1, 0, 4.1]

/** Follows the loop, slowing for bends and steering around anything slower. */
export class Runner {
  s: number
  total = 0
  lane: number
  hold = false
  private off: number
  private shy = 0
  private stuck = 0
  private honk = 0

  constructor(
    public v: Vehicle,
    private path: Path,
    lane: number,
    public pace: number,
    public corner: number,
  ) {
    this.lane = lane
    this.off = LANES[lane]
    this.s = path.locate(v.pos.x, v.pos.z).s
    v.driver = 'ai'
  }

  step(game: Game) {
    const v = this.v
    const path = this.path
    const now = path.locate(v.pos.x, v.pos.z).s
    this.total += path.span(this.s, now)
    this.s = now
    if (this.hold) {
      v.throttle = 0
      v.handbrake = true
      return
    }
    v.handbrake = false
    const speed = Math.max(0, v.speed)
    let want = this.pace
    for (let d = 0; d < 12 + (speed * speed) / 18; d += 5) {
      const bend = path.at(this.s + d).bend
      if (bend > 0.002) want = Math.min(want, Math.sqrt(this.corner / bend + 2 * 8 * Math.max(0, d - 4)))
    }

    this.shy -= STEP
    for (const o of game.vehicles) {
      if (o === v || Math.abs(o.pos.y - v.pos.y) > 3) continue
      const rx = o.pos.x - v.pos.x
      const rz = o.pos.z - v.pos.z
      if (Math.abs(rx) + Math.abs(rz) > 70) continue
      const ahead = rx * v.fwd.x + rz * v.fwd.z - 4.5
      const side = rx * v.left.x + rz * v.left.z
      const theirs = o.vel.x * v.fwd.x + o.vel.z * v.fwd.z
      if (ahead < -2 || ahead > 8 + speed * 1.3 || Math.abs(side) > 2.3 || theirs > speed + 1) continue
      if (this.shy <= 0) {
        this.shy = 1.4
        this.lane = this.lane === 0 ? 1 : this.lane === 2 ? 1 : side > 0 ? 0 : 2
      }
      if (ahead < 5 + speed * 0.35) want = Math.min(want, Math.max(0, theirs) + Math.max(0, ahead - 2) * 0.8)
    }
    const gap = this.person(game)
    if (gap < Infinity) {
      want = Math.min(want, Math.sqrt(2 * 9 * Math.max(0, gap - 2.5)))
      if (speed < 1.5 && (this.honk += STEP) > 1.4) {
        this.honk = -3.5
        game.audio.horn(v.pos, v.spec.mass)
      }
    }
    this.off += clamp(LANES[this.lane] - this.off, -5 * STEP, 5 * STEP)

    const aim = path.at(this.s + 7 + speed * 0.42, this.off)
    const d = wrapAngle(Math.atan2(aim.x - v.pos.x, aim.z - v.pos.z) - v.yaw)
    v.steer = clamp(d * 2.3, -1, 1)
    // Holds the brakes once stopped, or it would creep down the slopes.
    v.handbrake = want < 0.3 && Math.abs(v.speed) < 1
    v.throttle = want < 0.3 ? (v.speed > 0.4 ? -1 : 0) : clamp((want - v.speed) * 0.5, -1, 1)
    this.stuck = want > 4 && Math.abs(v.speed) < 1 ? this.stuck + STEP : 0
    if (this.stuck > 3) {
      this.stuck = 0
      this.recover()
    }
  }

  /** Clear road, in metres, before someone standing in the way. */
  private person(game: Game) {
    const v = this.v
    let gap = Infinity
    for (const h of game.humans) {
      if (h.hidden || h.dead || h.mount || Math.abs(h.pos.y - v.pos.y) > 3) continue
      if (h === game.player.human && game.player.perch === v) continue
      const rx = h.pos.x - v.pos.x
      const rz = h.pos.z - v.pos.z
      if (Math.abs(rx) + Math.abs(rz) > 90) continue
      // On a bend the road, not the bonnet, says who is in the way.
      const at = this.path.locate(h.pos.x, h.pos.z)
      const along = this.path.span(this.s, at.s)
      const lane = this.path.at(at.s)
      const off = (h.pos.x - lane.x) * Math.cos(lane.yaw) - (h.pos.z - lane.z) * Math.sin(lane.yaw)
      if (along < 0 || Math.abs(off - this.off) > v.spec.W / 2 + 0.9) continue
      gap = Math.min(gap, along - v.spec.L / 2)
    }
    return gap
  }

  private recover() {
    const p = this.path.at(this.s, LANES[this.lane])
    this.v.place(p.x, p.y + 0.1, p.z, p.yaw)
  }
}

/** The Bay Loop: a one-way elevated ring over the city and the water, with two ways on and two ways off. */
export class Highway {
  loop: Path
  ramps: Path[]
  runners: Runner[] = []
  start = 0
  /** Cars on the loop while the player is up there. */
  target = 9
  private timer = 0

  constructor(
    private scene: THREE.Scene,
    private phys: Physics,
    asphalt: THREE.Material,
  ) {
    this.loop = new Path(
      [
        [-160, -360, 60],
        [80, -360, 60],
        [80, -160, 24],
        [160, -160, 24],
        [160, 498, 85],
        [-160, 498, 85],
        [-160, 80, 24],
        [-240, 80, 24],
        [-240, -80, 24],
        [-160, -80, 24],
      ],
      true,
      6.6,
      (p) => deckY(p.z),
    )
    const rise = (from: number, to: number) => (p: { z: number }, s: number) =>
      0.04 + (deckY(p.z) - 0.05) * smooth(from, to, s)
    const fall = (from: number, to: number) => (p: { z: number }, s: number) =>
      0.04 + (deckY(p.z) - 0.05) * (1 - smooth(from, to, s))
    this.ramps = [
      new Path(
        [
          [0, 352, 0],
          [160, 352, 24],
          [160, 404, 0],
        ],
        false,
        4.6,
        rise(4, 136),
      ),
      new Path(
        [
          [-160, 404, 0],
          [-160, 352, 24],
          [-315, 352, 0],
        ],
        false,
        4.6,
        fall(64, 188),
      ),
      new Path(
        [
          [-320, -360, 0],
          [-60, -360, 0],
        ],
        false,
        4.6,
        rise(4, 172),
      ),
      new Path(
        [
          [20, -360, 0],
          [316, -360, 0],
        ],
        false,
        4.6,
        fall(48, 286),
      ),
    ]
    this.start = this.loop.locate(55, 498).s
    this.build(asphalt)
  }

  private build(asphalt: THREE.Material) {
    const solid = new Batch()
    const roads = [this.loop, ...this.ramps]
    const tops: number[] = []
    const strip: number[] = []
    const marks: number[] = []
    const concrete: number[] = []
    const quad = (out: number[], a: Spot, b: Spot, l0: number, y0: number, l1: number, y1: number) => {
      const p = (s: Spot, l: number, y: number) => [s.x + s.tz * l, s.y + y, s.z - s.tx * l]
      const [A, B, C, D] = [p(a, l0, y0), p(a, l1, y1), p(b, l1, y1), p(b, l0, y0)]
      out.push(...A, ...B, ...C, ...A, ...C, ...D)
    }
    const open = (road: Path, s: Spot, l: number) =>
      roads.some((o) => {
        if (o === road) return false
        const x = s.x + s.tz * l
        const z = s.z - s.tx * l
        const near = o.locate(x, z)
        return near.away < o.half + 0.1 && Math.abs(near.y - s.y) < 1.3
      })
    const euler = new THREE.Euler(0, 0, 0, 'YXZ')
    const quat = new THREE.Quaternion()
    const wall = (x: number, y: number, z: number, hx: number, hy: number, hz: number) =>
      this.phys.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, hy, hz)
          .setTranslation(x, y, z)
          .setRotation(quat)
          .setCollisionGroups(groups(LAYER.WORLD, 0xffff))
          .setFriction(0.3),
      )

    roads.forEach((road, r) => {
      const h = road.half
      const drop = r ? -0.012 : 0
      const count = road.closed ? road.spots.length : road.spots.length - 1
      for (let i = 0; i < count; i++) {
        const a = road.spot(i)
        const b = road.spot(i + 1)
        const mid = { ...a, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 }
        const len = Math.hypot(b.x - a.x, b.z - a.z)
        quad(tops, a, b, h, drop, -h, drop)
        euler.set(-Math.atan2(b.y - a.y, len), Math.atan2(b.x - a.x, b.z - a.z), 0)
        quat.setFromEuler(euler)
        const reach = (len * (1 + h * Math.abs(a.bend))) / 2 + 0.05
        const down = new THREE.Vector3(0, -0.4, 0).applyQuaternion(quat)
        wall(mid.x + down.x, mid.y + down.y, mid.z + down.z, h + 0.3, 0.4, reach)
        const thick = Math.min(0.9, a.y + 0.3)
        quad(concrete, a, b, -h - 0.3, -thick, h + 0.3, -thick)
        for (const side of [1, -1]) {
          const free = !open(road, mid, side * h)
          const [p, q] = side > 0 ? [h + 0.3, h] : [-h, -h - 0.3]
          if (free) {
            quad(concrete, a, b, p, side > 0 ? -thick : 0, p, 0.95)
            quad(concrete, a, b, p, 0.95, q, 0.95)
            quad(concrete, a, b, q, 0.95, q, side > 0 ? 0 : -thick)
            const inner = side > 0 ? h - 0.02 : -h + 0.02
            if (side > 0) quad(strip, a, b, inner, 0.8, inner, 0.66)
            else quad(strip, a, b, inner, 0.66, inner, 0.8)
            quad(marks, a, b, side * (h - 0.45) + 0.08, 0.03, side * (h - 0.45) - 0.08, 0.03)
            wall(
              mid.x + a.tz * side * (h + 0.15),
              mid.y + 0.5,
              mid.z - a.tx * side * (h + 0.15),
              0.15,
              0.6,
              (len * (1 + h * Math.abs(a.bend))) / 2 + 0.05,
            )
          }
        }
        if (!r && i % 3 === 0) for (const l of [-2.05, 2.05]) quad(marks, a, b, l + 0.08, 0.03, l - 0.08, 0.03)
        if (i % 4 === 0 && a.y > 2.4) this.pillar(solid, a, r === 0)
      }
    })

    const mesh = (pos: number[], mat: THREE.Material, shadow: boolean) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
      g.computeVertexNormals()
      const m = new THREE.Mesh(g, mat)
      m.castShadow = m.receiveShadow = shadow
      this.scene.add(m)
      return m
    }
    mesh(tops, asphalt, true)
    mesh(concrete, new THREE.MeshStandardNodeMaterial({ color: '#9aa0a0', roughness: 0.85 }), true)
    mesh(marks, new THREE.MeshStandardNodeMaterial({ color: '#d9dcd4', roughness: 0.8 }), false)
    const glow = new THREE.MeshBasicNodeMaterial()
    glow.colorNode = vec3(0.3, 0.27, 0.22).add(vec3(1.5, 0.72, 0.2).mul(uNight)) as any
    mesh(strip, glow, false)
    this.lamps(solid)
    this.bridge(solid)
    for (const [x, z, yaw, text, bg] of [
      [6, 352, -Math.PI / 2, '湾岸環状線 入口', '#1d6b4a'],
      [-312, -360, -Math.PI / 2, '湾岸環状線 入口', '#1d6b4a'],
      [-309, 352, Math.PI / 2, '出口 EXIT ONLY', '#8c2f22'],
      [310, -360, -Math.PI / 2, '出口 EXIT ONLY', '#8c2f22'],
    ] as const) {
      const b = board(text, 9, 1.8, bg)
      b.position.set(x, 6.4, z)
      b.rotation.y = yaw
      this.scene.add(b)
      const behind = x - Math.sin(yaw) * 0.2
      for (const o of [-5.4, 5.4]) {
        solid.cyl('#59646a', behind, 3.75, z + o, 0.16, 0.2, 7.5, 8)
        solid.box('#8b9191', behind, 0.2, z + o, 0.8, 0.4, 0.8)
        this.phys.box(behind, 3.75, z + o, 0.2, 3.75, 0.2)
      }
      for (const y of [5.9, 6.95]) solid.box('#59646a', behind, y, z, 0.16, 0.16, 10.8)
    }
    const m = new THREE.Mesh(solid.geometry(), new THREE.MeshStandardNodeMaterial({ vertexColors: true }))
    m.castShadow = m.receiveShadow = true
    this.scene.add(m)
  }

  private pillar(solid: Batch, p: Spot, wide: boolean) {
    const { x, z } = p
    if (Math.abs(x) < 335 && Math.abs(z) < 335) {
      const off = (v: number) => Math.abs(v - nodeAt(Math.round((v + 320) / 80)))
      const [ox, oz] = [off(x), off(z)]
      if (Math.min(ox, oz) > 0.4 || Math.max(ox, oz) < 17) return
      if (Math.abs(z - 280) < 9) return
    }
    const foot = Math.max(-9, seabedY(x, z))
    const top = p.y - 0.9
    const h = top - foot
    solid.box('#8b9191', x, foot + h / 2, z, 1.3, h, 1.3)
    if (wide) solid.box('#8b9191', x, top - 0.45, z, 9, 0.9, 1.5, Math.atan2(p.tx, p.tz))
    this.phys.box(x, foot + h / 2, z, 0.65, h / 2, 0.65)
  }

  private lamps(solid: Batch) {
    const spots: ReturnType<Path['at']>[] = []
    for (let s = 12; s < this.loop.length; s += 32) spots.push(this.loop.at(s, this.loop.half + 0.15))
    const arm = new THREE.Vector3()
    const head = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.9, 0.1, 0.3).translate(-2.2, 6.9, 0),
      new THREE.MeshBasicNodeMaterial(),
      spots.length,
    )
    ;(head.material as THREE.MeshBasicNodeMaterial).colorNode = vec3(0.6).add(vec3(2.1, 1.3, 0.6).mul(uNight)) as any
    const gm = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const uv: any = attribute('uv', 'vec2')
    gm.colorNode = vec3(1, 0.62, 0.3)
      .mul(
        float(1)
          .sub(smoothstep(0, 0.5, uv.sub(0.5).length()))
          .pow(1.8),
      )
      .mul(uNight)
      .mul(0.34) as any
    const pool = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(13, 26).rotateX(-Math.PI / 2).translate(-6.7, 0.05, 0),
      gm,
      spots.length,
    )
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler(0, 0, 0, 'YXZ')
    const one = new THREE.Vector3(1, 1, 1)
    spots.forEach((p, i) => {
      solid.cyl('#59646a', p.x, p.y + 3.9, p.z, 0.07, 0.12, 6, 6)
      arm.set(-1.2, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw)
      solid.box('#59646a', p.x + arm.x, p.y + 6.95, p.z + arm.z, 2.6, 0.09, 0.09, p.yaw)
      const s = 12 + i * 32
      const slope = (this.loop.at(s + 5).y - this.loop.at(s - 5).y) / 10
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromEuler(e.set(0, p.yaw, 0)), one)
      head.setMatrixAt(i, m)
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromEuler(e.set(-Math.atan(slope), p.yaw, 0)), one)
      pool.setMatrixAt(i, m)
    })
    for (const o of [head, pool]) {
      o.frustumCulled = false
      this.scene.add(o)
    }
  }

  private bridge(solid: Batch) {
    const z = 498
    const y = deckY(z)
    const bulbs: [number, number, number][] = []
    for (const tx of [-70, 70]) {
      for (const o of [-8.4, 8.4]) {
        solid.box('#e6e9e6', tx, 20, z + o, 2.2, 58, 2.2)
        this.phys.box(tx, 20, z + o, 1.1, 29, 1.1)
      }
      for (const at of [y - 2, 34, 47]) solid.box('#e6e9e6', tx, at, z, 1.8, 1.6, 15)
    }
    const cable = (x: number) => y + 5 + (x / 70) ** 2 * 26
    for (const o of [-8.4, 8.4])
      for (let x = -70; x < 70; x += 7) {
        const [a, b] = [cable(x), cable(x + 7)]
        const g = new THREE.BoxGeometry(Math.hypot(7, b - a), 0.28, 0.28).rotateZ(Math.atan2(b - a, 7))
        solid.add(g, '#e6e9e6', x + 3.5, (a + b) / 2, z + o)
        bulbs.push([x, a + 0.35, z + o])
        if (x > -70) solid.box('#c9cfce', x, (a + y) / 2, z + o, 0.09, a - y, 0.09)
      }
    // The road bends just past the towers, so the side cables come down to its edges instead of running straight on.
    const along = new THREE.Vector3(0, 0, 1)
    for (const tx of [-70, 70]) {
      const s = this.loop.locate(tx, z).s
      for (const o of [-8.4, 8.4]) {
        const end = this.loop.at(s - Math.sign(tx) * 42, o)
        const a = new THREE.Vector3(tx, 48, z + o)
        const b = new THREE.Vector3(end.x, end.y + 1.2, end.z)
        const way = b.clone().sub(a)
        const len = way.length()
        const g = new THREE.BoxGeometry(0.28, 0.28, len)
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(along, way.normalize()))
        solid.add(g, '#e6e9e6', (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
        solid.box('#c9cfce', b.x, end.y - 0.1, b.z, 2.2, 3, 3.6, end.yaw)
        for (let d = 0; d < len - 3; d += 7.5) bulbs.push([a.x + way.x * d, a.y + way.y * d + 0.35, a.z + way.z * d])
      }
    }
    const mat = new THREE.MeshBasicNodeMaterial()
    mat.colorNode = vec3(0.5).add(vec3(0.9, 2, 2.3).mul(uNight)) as any
    const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 8, 6), mat, bulbs.length)
    const m = new THREE.Matrix4()
    bulbs.forEach((b, i) => im.setMatrixAt(i, m.makeTranslation(...b)))
    im.frustumCulled = false
    this.scene.add(im)
  }

  /** True when a position is up on the loop or one of its ramps rather than underneath. */
  on(p: THREE.Vector3) {
    return [this.loop, ...this.ramps].some((r) => {
      const n = r.locate(p.x, p.z)
      return n.away < r.half + 1.5 && p.y > 1 && Math.abs(p.y - n.y) < 3
    })
  }

  add(
    game: Game,
    spec: string,
    s: number,
    lane: number,
    pace: number,
    corner: number,
    speed = 0,
    color?: string,
    path = this.loop,
  ) {
    const p = path.at(s, LANES[lane])
    const v = game.addVehicle(SPECS[spec], p.x, p.y + 0.1 - groundY(p.x, p.z), p.z, p.yaw, color)
    v.body.setLinvel({ x: Math.sin(p.yaw) * speed, y: 0, z: Math.cos(p.yaw) * speed }, true)
    return new Runner(v, path, lane, pace, corner)
  }

  step(game: Game) {
    const p = game.player.pos
    const up = p.y > 4
    this.runners = this.runners.filter((r) => {
      if (r.v.driver !== 'ai' || r.v.wrecked || r.v.sunk) return false
      if (dist2(r.v.pos.x, r.v.pos.z, p.x, p.z) > (up ? 330 : 200)) {
        game.removeVehicle(r.v)
        return false
      }
      r.step(game)
      return true
    })
    if ((this.timer += STEP) < 0.6) return
    this.timer = 0
    if (!up || this.runners.length >= this.target) return
    const me = this.loop.locate(p.x, p.z)
    if (me.away > 90) return
    const s = me.s + (Math.random() < 0.8 ? rand(140, 300) : -rand(130, 200))
    const at = this.loop.at(s)
    if (dist2(at.x, at.z, p.x, p.z) < 110) return
    if (game.vehicles.some((v) => dist2(v.pos.x, v.pos.z, at.x, at.z) < 16)) return
    const pace = rand(17, 23)
    this.runners.push(this.add(game, pick(TRAFFIC_MIX.filter(fast)), s, Math.floor(Math.random() * 3), pace, 9, 14))
  }
}
