import * as THREE from 'three/webgpu'
import {
  attribute,
  dot,
  floor,
  instanceIndex,
  int,
  ivec2,
  mix,
  mod,
  normalize,
  positionLocal,
  normalLocal,
  select,
  textureLoad,
  transformNormalToView,
  varying,
  vec3,
  vec4,
} from 'three/tsl'
import { BONE, BONES, JOINT, PARENT, PIECE, SLOT, SLOTS, sculpt } from './body'
import { clamp, damp, lerp, pick, wrapAngle } from './core'

export type Pose = 'move' | 'aim' | 'down' | 'swim' | 'punch' | 'hands'
export interface Look {
  skin: string
  hair: string
  top: string
  legs: string
  shoe: string
  accent: string
  /** Which optional pieces to show, as PIECE bits. */
  wear: number
  sleeves?: boolean
  size?: number
  cap?: boolean
}
const SKIN = ['#f0cba8', '#e2b48c', '#d9a57c', '#c68e63', '#8d5a3b']
const HAIR = ['#1d1a19', '#2b2220', '#171718', '#4b3427', '#8a8682', '#7a3b28']
const TOP = ['#e9e4d6', '#27405a', '#a63a2c', '#59704f', '#c99a3a', '#3a3f43', '#7f97a1', '#d5a295', '#1f6b73']
const LEGS = ['#2a3038', '#4b4a45', '#8b8068', '#1e2226', '#5a6a78']

export function randomLook(): Look {
  const chance = (p: number) => Math.random() < p
  const hair = pick([PIECE.crop, PIECE.crop, PIECE.bob, PIECE.long, PIECE.crop | PIECE.tail])
  const office = chance(0.2)
  const skirt = hair !== PIECE.crop && chance(0.4)
  const outer = office ? PIECE.tie : pick([0, 0, PIECE.jacket, PIECE.hood])
  return {
    skin: pick(SKIN),
    hair: pick(HAIR),
    top: office ? '#e9e8e2' : pick(TOP),
    legs: office ? pick(['#23272d', '#33373d']) : pick(LEGS),
    shoe: office ? '#1d1f21' : pick(['#e8e5dc', '#1d1f21', '#6a4731']),
    accent: pick(['#a63a2c', '#27405a', '#c99a3a', '#1f6b73', '#3a3f43']),
    wear: hair | outer | (skirt ? PIECE.skirt : 0) | (chance(0.18) ? PIECE.glasses : 0) | (chance(0.2) ? PIECE.bag : 0),
    sleeves: outer !== 0 || chance(0.4),
    size: 0.93 + Math.random() * 0.12,
  }
}
export const COP_LOOK: Look = {
  skin: SKIN[1],
  hair: '#1b1a1c',
  top: '#8fb0cf',
  legs: '#1c2a42',
  shoe: '#15171a',
  accent: '#1c2a42',
  wear: PIECE.crop | PIECE.cap | PIECE.vest,
  sleeves: true,
  cap: true,
}
export const CREW_LOOK: Look = {
  skin: SKIN[1],
  hair: '#171718',
  top: '#d8d2c4',
  legs: '#2a2c30',
  shoe: '#1d1f21',
  accent: '#1d1f21',
  wear: PIECE.crop | PIECE.jacket | PIECE.glasses,
  sleeves: true,
  size: 1.03,
}
export const MIKA: Look = {
  skin: SKIN[0],
  hair: '#1d1a19',
  top: '#e0892b',
  legs: '#26364a',
  shoe: '#c94f35',
  accent: '#26364a',
  wear: PIECE.crop | PIECE.tail | PIECE.jacket | PIECE.bag,
  sleeves: true,
}

const TAU = Math.PI * 2
/** Metres covered by one full cycle of both legs at a given speed. */
const stride = (gait: number) => 0.9 + 0.3 * gait

let nextId = 1
export class Human {
  id = nextId++
  pos = new THREE.Vector3()
  vel = new THREE.Vector3()
  /** Where the last physics step left this person, so frames can be drawn in between. */
  prev = new THREE.Vector3(0, -99, 0)
  prevYaw = 0
  yaw = 0
  phase = Math.random() * 6
  gait = 0
  pose: Pose = 'move'
  tilt = 0
  health = 100
  dead = false
  downFor = 0
  aimPitch = 0
  punch = 0
  armed = false
  hidden = false
  /** Off the ground, from 0 to 1, and how hard the last landing was. */
  air = 0
  land = 0
  airborne = false
  /** Where the head turns relative to the body. */
  gaze = 0
  clock = Math.random() * 50
  /** Direction of travel relative to the body: left, then ahead. */
  drift: [number, number] = [0, 1]
  turn = 0
  fist = -1
  private lastYaw = 0
  private lastPunch = 0
  /** The pose on screen, and the one being blended away from after a change. */
  shown = new Float32Array(BONES * 4)
  from = new Float32Array(BONES * 4)
  key = ''
  changed = -9
  constructor(public look: Look = randomLook()) {}

  advance(dt: number) {
    const flat = Math.hypot(this.vel.x, this.vel.z)
    const down = this.downFor > 0 || this.dead
    this.clock += dt
    this.gait = damp(this.gait, down ? 0 : flat, 12, dt)
    this.phase += (this.gait * dt * TAU) / stride(this.gait)
    this.tilt = damp(this.tilt, down ? 1 : 0, 8, dt)
    if (this.punch > this.lastPunch) this.fist *= -1
    this.punch = this.lastPunch = Math.max(0, this.punch - dt * 3)
    if (this.air > 0.5 && !this.airborne) this.land = 1
    this.air = damp(this.air, this.airborne ? 1 : 0, this.airborne ? 9 : 16, dt)
    this.land = Math.max(0, this.land - dt * 3.5)
    const spin = wrapAngle(this.yaw - this.lastYaw) / dt
    this.lastYaw = this.yaw
    this.turn = damp(this.turn, clamp(spin, -6, 6), 7, dt)
    if (flat > 0.4) {
      const s = Math.sin(this.yaw)
      const c = Math.cos(this.yaw)
      this.drift[0] = damp(this.drift[0], (this.vel.x * c - this.vel.z * s) / flat, 12, dt)
      this.drift[1] = damp(this.drift[1], (this.vel.x * s + this.vel.z * c) / flat, 12, dt)
    }
  }
}

const MAX = 90
const PAL = BONES * 3
const WIDTH = PAL + SLOTS + 1
const THIGH = 0.42
const SHIN = 0.4
const UPPER = 0.27
const FORE = 0.245

const e = new THREE.Euler()
const one = new THREE.Vector3(1, 1, 1)
const v = new THREE.Vector3()
const base = new THREE.Matrix4()
const local = new THREE.Matrix4()
const Q = JOINT.map(() => new THREE.Quaternion())
const W = JOINT.map(() => new THREE.Matrix4())
const OFFSET = JOINT.map(([x, y, z], i) => {
  const p = PARENT[i] < 0 ? [0, 0, 0] : JOINT[PARENT[i]]
  return new THREE.Vector3(x - p[0], y - p[1], z - p[2])
})
const qa = new THREE.Quaternion()
const qb = new THREE.Quaternion()
const at = new THREE.Vector3()
const hip = new THREE.Vector3()
const seg = new THREE.Vector3()
const elbow = new THREE.Vector3()
const pole = new THREE.Vector3()
const hx = new THREE.Vector3()
const hy = new THREE.Vector3()
const hz = new THREE.Vector3()
const colour = new THREE.Color()

const turnTo = (q: THREE.Quaternion, x: number, y = 0, z = 0) => q.setFromEuler(e.set(x, y, z, 'XYZ'))
const corner = (a: number, b: number, c: number) => Math.acos(clamp((a * a + b * b - c * c) / (2 * a * b), -1, 1))

/** Bends an arm so the wrist reaches a point given relative to the chest. `out` says where the elbow goes. */
function reach(side: number, x: number, y: number, z: number, out: number) {
  const arm = side > 0 ? BONE.armL : BONE.armR
  const s = OFFSET[arm]
  seg.set(x, y, z).sub(s)
  const d = clamp(seg.length(), 0.08, UPPER + FORE - 0.004)
  seg.normalize()
  pole.set(side * out, -1, -0.15)
  pole.addScaledVector(seg, -pole.dot(seg)).normalize()
  const a = corner(UPPER, d, FORE)
  elbow
    .copy(seg)
    .multiplyScalar(Math.cos(a) * UPPER)
    .addScaledVector(pole, Math.sin(a) * UPPER)
  const fore = at.copy(seg).multiplyScalar(d).sub(elbow).normalize()
  hy.copy(elbow).normalize()
  hx.crossVectors(fore, hy).normalize()
  const frame = (q: THREE.Quaternion, along: THREE.Vector3) => {
    const up = seg.copy(along).negate()
    hz.crossVectors(hx, up)
    return q.setFromRotationMatrix(local.makeBasis(hx, up, hz))
  }
  frame(qa, hy)
  frame(qb, fore)
  Q[arm].copy(qa)
  Q[arm + 1].copy(qa).invert().multiply(qb)
  return qb
}

function solve(h: Human) {
  const run = clamp((h.gait - 1.6) / 5.5, 0, 1)
  const go = Math.min(1, h.gait / 0.7) * (1 - h.air) * (1 - h.tilt)
  const swim = h.pose === 'swim'
  const aim = h.pose === 'aim'
  const cycle = h.phase / TAU
  const beat = Math.cos(h.phase)
  const idle = 1 - Math.min(1, h.gait)
  const breath = Math.sin(h.clock * 1.8)
  const settle = Math.sin(h.clock * 0.45 + h.id) * idle
  const hurry = h.drift[1]

  const lean = aim ? 0.04 : (0.03 + run * 0.24) * go * hurry
  const dip = 0.014 + go * (0.022 + run * 0.055) + Math.sin(h.land * Math.PI) * 0.17
  const bob = go * lerp(-0.016, 0.034, run) * Math.cos(h.phase * 2)
  const px = settle * 0.018 - Math.sin(h.phase) * 0.018 * go * (1 - run)
  const py = JOINT[0][1] - dip - bob
  turnTo(
    Q[BONE.pelvis],
    lean * 0.55 + h.land * 0.16,
    -beat * go * lerp(0.1, 0.2, run),
    settle * 0.03 - h.turn * 0.028 * run - Math.sin(h.phase) * 0.035 * go,
  )
  const twist = h.punch > 0 ? -h.fist * Math.sin((1 - h.punch) * Math.PI) * 0.55 : 0
  turnTo(Q[BONE.belly], lean * 0.3 + breath * 0.008, beat * go * lerp(0.08, 0.2, run) + twist * 0.4, 0)
  turnTo(
    Q[BONE.chest],
    lean * 0.15 - breath * 0.012 + h.land * 0.12,
    beat * go * lerp(0.1, 0.24, run) + twist * 0.6,
    -settle * 0.02,
  )
  const glance = h.gaze || Math.sin(h.clock * 0.37 + h.id * 2) * Math.sin(h.clock * 0.23) * 0.5
  turnTo(
    Q[BONE.head],
    -lean * 0.85 - (aim ? h.aimPitch * 0.7 : 0) - h.land * 0.15 + (swim ? -0.9 : 0),
    (aim ? 0 : clamp(glance, -1, 1)) - beat * go * 0.12 - twist * 0.8,
    0,
  )

  const duty = lerp(0.6, 0.34, run)
  const half = (stride(h.gait) * duty) / 2
  for (const side of [1, -1]) {
    const thigh = side > 0 ? BONE.legL : BONE.legR
    if (swim) {
      const kick = Math.sin(h.phase * 2.2) * side
      turnTo(Q[thigh], kick * 0.38)
      turnTo(Q[thigh + 1], 0.25 + Math.max(0, -kick) * 0.4)
      turnTo(Q[thigh + 2], 0.9)
      continue
    }
    const u = (((cycle + (side > 0 ? 0 : 0.5)) % 1) + 1) % 1
    let along: number
    let lift = 0
    let foot: number
    if (u < duty) {
      const t = u / duty
      along = half * (1 - 2 * t)
      const off = Math.max(0, (t - 0.55) / 0.45)
      foot = off * off * lerp(0.55, 0.75, run) - Math.max(0, 1 - t / 0.18) * lerp(0.28, 0.05, run)
      lift = off * off * lerp(0.055, 0.08, run)
    } else {
      const t = (u - duty) / (1 - duty)
      const ease = t * t * (3 - 2 * t)
      along = half * (2 * ease - 1)
      lift = Math.sin(Math.PI * t ** 0.8) * lerp(0.075, 0.36, run) + (1 - t) ** 3 * 0.06
      foot = lerp(0.6, -0.28 * (1 - run), ease) + Math.sin(Math.PI * t) * run * 0.5
    }
    const rest = side * 0.035 * idle
    let x = side * lerp(0.1, 0.065, run) + along * h.drift[0] * go
    let y = JOINT[12][1] + lift * go
    let z = along * h.drift[1] * go + rest
    foot *= go * Math.sign(h.drift[1] || 1)
    x = lerp(x, side * 0.1, h.air)
    y = lerp(y, side > 0 ? 0.36 : 0.2, h.air)
    z = lerp(z, side > 0 ? 0.2 : -0.2, h.air)
    foot = lerp(foot, 0.5, h.air)

    hip.copy(OFFSET[thigh]).applyQuaternion(Q[BONE.pelvis])
    const dx = x - hip.x - px
    const dy = y - hip.y - py
    const dz = z - hip.z
    const flat = Math.hypot(dy, dz)
    const d = clamp(Math.hypot(dx, flat), 0.25, THIGH + SHIN - 0.002)
    const swing = Math.atan2(dz, -dy) + corner(THIGH, d, SHIN)
    const knee = Math.PI - corner(THIGH, SHIN, d)
    qa.setFromEuler(e.set(-swing, 0, Math.atan2(dx, flat), 'ZXY'))
    Q[thigh].copy(Q[BONE.pelvis]).invert().multiply(qa)
    turnTo(Q[thigh + 1], knee)
    turnTo(Q[thigh + 2], foot + swing - knee)
  }

  const guard = h.punch > 0 && !aim && !swim
  for (const side of [1, -1]) {
    const arm = side > 0 ? BONE.armL : BONE.armR
    Q[arm + 2].identity()
    if (aim) {
      const p = h.aimPitch
      const c = Math.cos(p)
      const s = Math.sin(p)
      const f =
        side < 0
          ? reach(side, -0.055, 0.21 + s * 0.44, 0.02 + c * 0.44, 0.35)
          : reach(side, 0.005, 0.185 + s * 0.42, 0.02 + c * 0.42, 0.5)
      Q[arm + 2]
        .copy(f)
        .invert()
        .multiply(turnTo(qa, -Math.PI / 2 - p, side * -0.25))
      continue
    }
    if (guard) {
      const hit = side === h.fist ? Math.sin((1 - h.punch) * Math.PI) ** 0.7 : 0
      reach(side, side * lerp(0.1, 0.02, hit), lerp(0.2, 0.23, hit), lerp(0.24, 0.52, hit), 0.5)
      continue
    }
    if (swim) {
      turnTo(Q[arm], -Math.PI + Math.sin(h.phase + side) * 1.15, 0, side * 0.25)
      turnTo(Q[arm + 1], -0.25)
      continue
    }
    if (h.pose === 'hands') {
      turnTo(Q[arm], -2.55 + Math.sin(h.clock * 9 + side) * 0.07, 0, side * 0.32)
      turnTo(Q[arm + 1], -0.75)
      continue
    }
    const swing = -beat * side * go
    const hang = h.armed && side < 0 ? 0.5 : 0
    turnTo(
      Q[arm],
      -swing * lerp(0.36, 0.78, run) + run * 0.18 - h.air * 0.12 + breath * 0.01,
      -side * run * 0.32,
      side * (0.07 + h.air * 0.95 + run * 0.06),
    )
    turnTo(Q[arm + 1], -(0.2 + run * 1.3 + Math.max(0, swing) * 0.3 + h.air * 0.35 + hang * (1 - run)))
    turnTo(Q[arm + 2], 0, 0, -side * 0.06)
  }

  if (h.tilt > 0.01) {
    const r = (n: number) => Math.abs(Math.sin(h.id * 12.9898 + n * 78.233) * 43758.5453) % 1
    const flop = (b: number, x: number, y: number, z: number) => Q[b].slerp(turnTo(qa, x, y, z), h.tilt)
    flop(BONE.head, 0.12, (r(1) - 0.5) * 1.5, 0)
    flop(BONE.belly, 0.04, (r(2) - 0.5) * 0.3, 0)
    for (const side of [1, -1]) {
      const arm = side > 0 ? BONE.armL : BONE.armR
      const leg = side > 0 ? BONE.legL : BONE.legR
      flop(arm, 0.05, 0, side * (0.5 + r(3 + side) * 1.5))
      flop(arm + 1, -0.15, 0, side * r(6 + side) * 1)
      const bent = r(9 + side)
      flop(leg, -bent * 0.65, 0, side * (0.1 + r(12 + side) * 0.3))
      flop(leg + 1, bent * 1.2, 0, 0)
      flop(leg + 2, 0.45, side * 0.4, 0)
    }
  }
  return { px, py }
}

export class HumanRenderer {
  private data = new Float32Array(WIDTH * MAX * 4)
  private tex = new THREE.DataTexture(this.data, WIDTH, MAX, THREE.RGBAFormat, THREE.FloatType)
  private near: THREE.Mesh<THREE.InstancedBufferGeometry>
  private far: THREE.Mesh<THREE.InstancedBufferGeometry>
  private alpha = 1
  private paint = new WeakMap<Look, Float32Array>()

  constructor(scene: THREE.Scene) {
    this.tex.needsUpdate = true
    this.near = this.build(false)
    this.far = this.build(true)
    scene.add(this.near, this.far)
  }

  /** Near people fill the texture's rows from the top and far people from the bottom. */
  private build(coarse: boolean) {
    const line: any = coarse ? int(MAX - 1).sub(int(instanceIndex)) : int(instanceIndex)
    const load = (x: any): any => (textureLoad as any)(this.tex, ivec2(int(x), line))
    const bind: any = attribute('bind', 'vec4')
    const piece: any = attribute('piece', 'float')
    const row = (bone: any, k: number) => load(bone.mul(3).add(k))
    const rows: any[] = [0, 1, 2].map((k) => mix(row(bind.x, k), row(bind.y, k), bind.z))
    const apply = (p: any): any => (vec3 as any)(dot(rows[0], p), dot(rows[1], p), dot(rows[2], p))
    const worn = mod(floor(load(PAL + SLOTS).x.div(piece.max(1))), 2).greaterThan(0.5)
    const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.78 })
    // Pieces a person is not wearing shrink to a point, which draws nothing.
    mat.positionNode = apply(vec4(select(piece.lessThan(0.5).or(worn), positionLocal, vec3(0, 1.2, 0)), 1)) as any
    mat.normalNode = normalize(
      transformNormalToView(varying(apply(vec4(normalLocal, 0)) as any, 'bodyNormal') as any),
    ) as any
    mat.colorNode = varying(load(bind.w.add(PAL)).xyz, 'bodyColour') as any
    const mesh = new THREE.Mesh(sculpt(coarse), mat)
    mesh.frustumCulled = false
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }

  private colours(L: Look) {
    let c = this.paint.get(L)
    if (!c) {
      c = new Float32Array(SLOTS * 4)
      const set = (slot: number, css: string) => {
        colour.set(css)
        c!.set([colour.r, colour.g, colour.b, 1], slot * 4)
      }
      set(SLOT.skin, L.skin)
      set(SLOT.hair, L.hair)
      set(SLOT.top, L.top)
      set(SLOT.legs, L.legs)
      set(SLOT.shoe, L.shoe)
      set(SLOT.fore, L.sleeves ? L.top : L.skin)
      set(SLOT.accent, L.accent)
      set(SLOT.dark, '#1a1c1f')
      set(SLOT.white, '#f1ece0')
      set(SLOT.shin, L.wear & PIECE.skirt ? L.skin : L.legs)
      set(SLOT.lip, '#a85a4c')
      this.paint.set(L, c)
    }
    return c
  }

  draw(list: Human[], eye: THREE.Vector3, alpha = 1) {
    this.alpha = alpha
    let near = 0
    let far = 0
    for (const h of list) {
      const d = (h.pos.x - eye.x) ** 2 + (h.pos.z - eye.z) ** 2
      if (h.hidden || near + far >= MAX || d > 150 ** 2) continue
      this.one(h, d < 18 ** 2 ? near++ : MAX - 1 - far++)
    }
    this.near.geometry.instanceCount = near
    this.far.geometry.instanceCount = far
    this.near.visible = near > 0
    this.far.visible = far > 0
    this.tex.needsUpdate = true
  }

  private one(h: Human, n: number) {
    const { px, py } = solve(h)
    const key = h.pose + (h.punch > 0)
    if (h.key !== key) {
      if (h.key) {
        h.from.set(h.shown)
        h.changed = h.clock
      }
      h.key = key
    }
    const fade = 1 - (h.clock - h.changed) / 0.16
    for (let i = 0; i < BONES; i++) {
      if (fade > 0) Q[i].slerp(qa.fromArray(h.from, i * 4), fade * fade * (3 - 2 * fade))
      Q[i].toArray(h.shown, i * 4)
    }

    const swim = h.pose === 'swim'
    const far = h.prev.distanceToSquared(h.pos) > 4
    const back = far ? 0 : 1 - this.alpha
    const yaw = h.yaw - wrapAngle(h.yaw - h.prevYaw) * back
    e.set(h.tilt * -1.5 + (swim ? 1.25 : 0), yaw, 0, 'YXZ')
    const size = h.look.size ?? 1
    base.compose(
      v.lerpVectors(h.pos, h.prev, back).setY(v.y + h.tilt * 0.13 + (swim ? 0.25 : 0)),
      qa.setFromEuler(e),
      at.set(size, size, size),
    )
    const o = n * WIDTH * 4
    const d = this.data
    for (let i = 0; i < BONES; i++) {
      v.copy(OFFSET[i])
      if (i === 0) v.set(px, py, 0)
      local.compose(v, Q[i], one)
      W[i].multiplyMatrices(PARENT[i] < 0 ? base : W[PARENT[i]], local)
      const m = W[i].elements
      const [x, y, z] = JOINT[i]
      for (let r = 0; r < 3; r++) {
        const k = o + (i * 3 + r) * 4
        d[k] = m[r]
        d[k + 1] = m[4 + r]
        d[k + 2] = m[8 + r]
        d[k + 3] = m[12 + r] - m[r] * x - m[4 + r] * y - m[8 + r] * z
      }
    }
    d.set(this.colours(h.look), o + PAL * 4)
    d[o + (PAL + SLOTS) * 4] = h.look.wear | (h.armed && h.tilt < 0.5 ? PIECE.gun : 0)
  }
}
