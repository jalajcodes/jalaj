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
  shorts?: boolean
  size?: number
  /** How broad they are for their height. */
  build?: number
  /** What they get out while walking. The umbrella only comes out in the rain. */
  phone?: boolean
  umbrella?: boolean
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
  const outer = office ? PIECE.tie : pick([0, 0, PIECE.jacket, PIECE.jacket, PIECE.hood, PIECE.coat])
  return {
    skin: pick(SKIN),
    hair: pick(HAIR),
    top: office ? '#e9e8e2' : pick(TOP),
    legs: office ? pick(['#23272d', '#33373d']) : pick(LEGS),
    shoe: office ? '#1d1f21' : pick(['#e8e5dc', '#1d1f21', '#6a4731']),
    accent: pick(['#a63a2c', '#27405a', '#c99a3a', '#1f6b73', '#3a3f43', '#7a6a55', '#59704f']),
    wear: hair | outer | (skirt ? PIECE.skirt : 0) | (chance(0.18) ? PIECE.glasses : 0) | (chance(0.2) ? PIECE.bag : 0),
    sleeves: outer !== 0 || chance(0.4),
    shorts: outer === 0 && !skirt && chance(0.35),
    size: 0.93 + Math.random() * 0.12,
    build: 0.93 + Math.random() * 0.2,
    phone: chance(0.25),
    umbrella: chance(0.75),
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
  top: '#f1ece0',
  legs: '#26364a',
  shoe: '#c94f35',
  accent: '#e0892b',
  wear: PIECE.crop | PIECE.tail | PIECE.jacket | PIECE.bag,
  sleeves: true,
}

/** Where a rider or driver puts themselves, in metres from the ground under the middle of the vehicle. */
export interface Seat {
  hip: [y: number, z: number]
  hands: [x: number, y: number, z: number]
  feet: [x: number, y: number, z: number]
  lean: number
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
  /** Reeling from a punch, from 1 to 0, and which way it pushed the body: left, then ahead. */
  reel = 0
  blow: [number, number] = [0, 0]
  /** Punches taken since last standing steady. The third one floors them. */
  private taken = 0
  private steady = 0
  aimPitch = 0
  punch = 0
  armed = false
  hidden = false
  /** Height of the expressway for someone left up there, as the ground is far below. */
  deck = -99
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
  /** How hard they are speeding up to the left and ahead, which the body leans into. */
  push: [number, number] = [0, 0]
  /** 0 standing, 1 sitting on `seat`. */
  sit = 0
  seat: Seat | null = null
  /** Carries the body along with a vehicle, in place of its own position. */
  mount: THREE.Matrix4 | null = null
  /** Rider's lean in a bend, and how far the left foot is down on the road. */
  roll = 0
  prop = 0
  /** How far the nearer arm is stretched out to `handle`, given relative to the feet. */
  grab = 0
  handle = new THREE.Vector3()
  helmet = false
  holding: 'phone' | 'umbrella' | null = null
  private raised = 0
  private lastHeld: 'phone' | 'umbrella' | null = null
  fist = -1
  private lastYaw = 0
  private lastX = 0
  private lastZ = 0
  private lastPunch = 0
  /** The pose on screen, and the one being blended away from after a change. */
  shown = new Float32Array(BONES * 4)
  from = new Float32Array(BONES * 4)
  key = ''
  changed = -9
  constructor(public look: Look = randomLook()) {}

  /** What the right hand is lifting, and how far up it is. */
  get lifted() {
    return { thing: this.raised > 0.05 ? this.lastHeld : null, k: this.raised }
  }

  /** Takes a punch travelling along `yaw`. */
  punched(yaw: number) {
    const down = this.downFor > 0
    this.taken++
    this.steady = 2.5
    this.reel = 1
    const a = yaw - this.yaw
    this.blow = [Math.sin(a), Math.cos(a)]
    const floored = this.dead || this.taken > 2
    this.vel.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(floored ? 3 : 2.2)
    if (floored) this.vel.y = 2
    if (this.dead || down) return
    if (floored) {
      this.downFor = 1.4
      this.taken = 0
    }
  }

  advance(dt: number) {
    this.reel = Math.max(0, this.reel - dt * 1.8)
    if ((this.steady -= dt) <= 0) this.taken = 0
    const flat = Math.hypot(this.vel.x, this.vel.z)
    const down = this.downFor > 0 || this.dead
    this.clock += dt
    this.gait = damp(this.gait, down ? 0 : flat, 12, dt)
    this.phase += (this.gait * dt * TAU) / stride(this.gait)
    this.tilt = damp(this.tilt, down ? 1 : 0, down ? 8 : 4.5, dt)
    if (!down && this.tilt < 0.01) this.tilt = 0
    const ax = clamp((this.vel.x - this.lastX) / dt, -14, 14)
    const az = clamp((this.vel.z - this.lastZ) / dt, -14, 14)
    this.lastX = this.vel.x
    this.lastZ = this.vel.z
    const sy = Math.sin(this.yaw)
    const cy = Math.cos(this.yaw)
    this.push[0] = damp(this.push[0], down ? 0 : ax * cy - az * sy, 7, dt)
    this.push[1] = damp(this.push[1], down ? 0 : ax * sy + az * cy, 7, dt)
    if (this.holding) this.lastHeld = this.holding
    const out = this.holding && this.pose === 'move' && !down && this.gait < 3.4
    this.raised = damp(this.raised, out ? 1 : 0, 6, dt)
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
const huge = new THREE.Vector3(2.4, 2.4, 2.4)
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

const inv = new THREE.Quaternion()
const stand = JOINT.map(() => new THREE.Quaternion())
const qc = new THREE.Quaternion()
const grip = new THREE.Vector3()

/** Turns a point given relative to the feet into one relative to the chest, for `reach`. */
function toChest(p: THREE.Vector3, px: number, py: number, pz: number) {
  p.x -= px
  p.y -= py
  p.z -= pz
  p.applyQuaternion(inv.copy(Q[BONE.pelvis]).invert())
  p.sub(OFFSET[BONE.belly]).applyQuaternion(inv.copy(Q[BONE.belly]).invert())
  return p.sub(OFFSET[BONE.chest]).applyQuaternion(inv.copy(Q[BONE.chest]).invert())
}

/** Bends a leg so the ankle reaches a point, for hips that have moved to (px, py, pz). */
function leg(side: number, x: number, y: number, z: number, foot: number, px: number, py: number, pz: number) {
  const thigh = side > 0 ? BONE.legL : BONE.legR
  hip.copy(OFFSET[thigh]).applyQuaternion(Q[BONE.pelvis])
  const dx = x - hip.x - px
  const dy = y - hip.y - py
  const dz = z - hip.z - pz
  const flat = Math.hypot(dy, dz)
  const d = clamp(Math.hypot(dx, flat), 0.25, THIGH + SHIN - 0.002)
  const swing = Math.atan2(dz, -dy) + corner(THIGH, d, SHIN)
  const knee = Math.PI - corner(THIGH, SHIN, d)
  qa.setFromEuler(e.set(-swing, 0, Math.atan2(dx, flat), 'ZXY'))
  Q[thigh].copy(Q[BONE.pelvis]).invert().multiply(qa)
  turnTo(Q[thigh + 1], knee)
  turnTo(Q[thigh + 2], foot + swing - knee)
}

function seated(h: Human, seat: Seat) {
  const [hy, hz] = seat.hip
  const sway = Math.sin(h.clock * 1.7) * 0.008
  turnTo(Q[BONE.pelvis], seat.lean * 0.45, 0, -h.roll * 0.1)
  turnTo(Q[BONE.belly], seat.lean * 0.35 + sway, 0, -h.roll * 0.12)
  turnTo(Q[BONE.chest], seat.lean * 0.2 - sway, 0, -h.roll * 0.08)
  // The head stays closer to upright than the machine does.
  turnTo(Q[BONE.head], -seat.lean * 0.8, clamp(h.roll, -0.6, 0.6) * 0.5, h.roll * 0.55)
  for (const side of [1, -1]) {
    const [fx, fy, fz] = seat.feet
    const down = side > 0 ? h.prop : 0
    leg(side, side * lerp(fx, 0.34, down), lerp(fy, 0.09, down), lerp(fz, hz + 0.12, down), 0.1 * (1 - down), 0, hy, hz)
    const [x, y, z] = seat.hands
    // The wrist stays behind and above the bar, so the fingers fold over it.
    toChest(grip.set(side * x, y + 0.035, z - 0.085), 0, hy, hz)
    reach(side, grip.x, grip.y, grip.z, 0.7)
    turnTo(Q[(side > 0 ? BONE.armL : BONE.armR) + 2], 0.45)
  }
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

  // Peaks as the fist lands, then eases off.
  const jolt = Math.sin(Math.PI * h.reel ** 2.2) * (1 - h.tilt)
  const back = h.blow[1] * jolt
  const aside = -h.blow[0] * jolt
  const lean = aim ? 0.04 : (0.03 + run * 0.24) * go * hurry
  const rising = h.downFor > 0 || h.dead ? 0 : Math.sin(Math.PI * clamp(h.tilt, 0, 1))
  const dip = 0.014 + go * (0.022 + run * 0.055) + Math.sin(h.land * Math.PI) * 0.17 + rising * 0.34
  const bob = go * lerp(-0.016, 0.034, run) * Math.cos(h.phase * 2)
  const px = settle * 0.032 - Math.sin(h.phase) * 0.018 * go * (1 - run)
  const py = JOINT[0][1] - dip - bob
  turnTo(
    Q[BONE.pelvis],
    lean * 0.55 + h.land * 0.16 + h.push[1] * 0.011 + rising * 0.5,
    -beat * go * lerp(0.1, 0.2, run),
    settle * 0.055 - h.turn * 0.028 * run - h.push[0] * 0.01 - Math.sin(h.phase) * 0.035 * go,
  )
  const twist = h.punch > 0 ? -h.fist * Math.sin((1 - h.punch) * Math.PI) * 0.55 : 0
  turnTo(
    Q[BONE.belly],
    lean * 0.3 + breath * 0.008 + h.push[1] * 0.006 + back * 0.15,
    beat * go * lerp(0.08, 0.2, run) + twist * 0.4,
    aside * 0.2,
  )
  turnTo(
    Q[BONE.chest],
    lean * 0.15 - breath * 0.012 + h.land * 0.12 + back * 0.17,
    beat * go * lerp(0.1, 0.24, run) + twist * 0.6 + jolt * 0.35,
    -settle * 0.06 + aside * 0.2,
  )
  const held = h.lifted
  const reading = held.thing === 'phone' ? held.k : 0
  const glance = h.gaze || Math.sin(h.clock * 0.37 + h.id * 2) * Math.sin(h.clock * 0.23) * 0.5
  turnTo(
    Q[BONE.head],
    -lean * 0.85 - (aim ? h.aimPitch * 0.7 : 0) - h.land * 0.15 + (swim ? -0.9 : 0) + reading * 0.42 + back * 0.36,
    (aim ? 0 : clamp(glance, -1, 1) * (1 - reading * 0.8)) - beat * go * 0.12 - twist * 0.8 + jolt * 0.6,
    aside * 0.35,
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

    leg(side, x, y, z, foot, px, py, 0)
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
    if (jolt > 0.01) {
      turnTo(Q[arm], -0.5 * jolt, 0, side * (0.07 + jolt * (side > 0 ? 0.75 : 0.5)))
      turnTo(Q[arm + 1], -0.2 - jolt * 0.9)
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
    if (side < 0 && held.thing) {
      for (let i = arm; i < arm + 3; i++) stand[i].copy(Q[i])
      const phone = held.thing === 'phone'
      const f = phone ? reach(side, -0.06, 0.1, 0.3, 0.6) : reach(side, -0.15, 0.03, 0.27, 0.5)
      qc.copy(Q[BONE.pelvis]).multiply(Q[BONE.belly]).multiply(Q[BONE.chest])
      Q[arm + 2].copy(qc.multiply(f)).invert()
      Q[arm + 2].multiply(turnTo(qa, -Math.PI / 2 - (phone ? 0.5 : -0.06)))
      for (let i = arm; i < arm + 3; i++) Q[i].copy(stand[i].slerp(Q[i], held.k))
    }
  }

  if (h.grab > 0.01) {
    const side = h.handle.x > 0 ? 1 : -1
    const arm = side > 0 ? BONE.armL : BONE.armR
    for (let i = arm; i < arm + 2; i++) stand[i].copy(Q[i])
    toChest(grip.copy(h.handle), px, py, 0)
    reach(side, grip.x, grip.y, grip.z, 0.5)
    for (let i = arm; i < arm + 2; i++) Q[i].copy(stand[i].slerp(Q[i], h.grab))
  }

  if (h.tilt > 0.01) {
    const r = (n: number) => Math.abs(Math.sin(h.id * 12.9898 + n * 78.233) * 43758.5453) % 1
    const flop = (b: number, x: number, y: number, z: number) => Q[b].slerp(turnTo(qa, x, y, z), h.tilt)
    flop(BONE.head, 0.12, (r(1) - 0.5) * 1.5, 0)
    flop(BONE.belly, 0.04, (r(2) - 0.5) * 0.3, 0)
    for (const side of [1, -1]) {
      const arm = side > 0 ? BONE.armL : BONE.armR
      const thigh = side > 0 ? BONE.legL : BONE.legR
      flop(arm, 0.05, 0, side * (0.5 + r(3 + side) * 1.5))
      flop(arm + 1, -0.15, 0, side * r(6 + side) * 1)
      const bent = r(9 + side)
      flop(thigh, -bent * 0.65, 0, side * (0.1 + r(12 + side) * 0.3))
      flop(thigh + 1, bent * 1.2, 0, 0)
      flop(thigh + 2, 0.45, side * 0.4, 0)
    }
  }
  if (h.seat && h.sit > 0) {
    Q.forEach((q, i) => stand[i].copy(q))
    seated(h, h.seat)
    Q.forEach((q, i) => q.copy(stand[i].slerp(q, h.sit)))
    if (!h.mount) {
      // Ducks under the door frame on the way through.
      const duck = Math.sin(Math.PI * h.sit) * 0.45
      Q[BONE.belly].multiply(turnTo(qa, duck))
      Q[BONE.chest].multiply(turnTo(qa, duck))
    }
    return {
      px: px * (1 - h.sit),
      py: lerp(py, h.seat.hip[0], h.sit),
      pz: h.seat.hip[1] * h.sit,
    }
  }
  return { px, py, pz: 0 }
}

export class HumanRenderer {
  private data = new Float32Array(WIDTH * MAX * 4)
  private tex = new THREE.DataTexture(this.data, WIDTH, MAX, THREE.RGBAFormat, THREE.FloatType)
  private near: THREE.Mesh<THREE.InstancedBufferGeometry>
  private far: THREE.Mesh<THREE.InstancedBufferGeometry>
  private alpha = 1
  bigHeads = false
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
    mat.colorNode = varying(load(bind.w.add(PAL)).xyz.mul(attribute('shade', 'float')), 'bodyColour') as any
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
      const over = L.wear & (PIECE.jacket | PIECE.coat)
      set(SLOT.sleeve, over ? L.accent : L.top)
      set(SLOT.fore, over ? L.accent : L.sleeves ? L.top : L.skin)
      set(SLOT.accent, L.accent)
      set(SLOT.dark, '#1a1c1f')
      set(SLOT.white, '#f1ece0')
      set(SLOT.shin, L.wear & PIECE.skirt || L.shorts ? L.skin : L.legs)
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
    const { px, py, pz } = solve(h)
    const key = h.pose + (h.punch > 0) + (h.reel > 0) + !!h.mount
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
      at.set(size * (h.look.build ?? 1), size, size * (h.look.build ?? 1)),
    )
    if (h.mount) base.copy(h.mount)
    const o = n * WIDTH * 4
    const d = this.data
    for (let i = 0; i < BONES; i++) {
      v.copy(OFFSET[i])
      if (i === 0) v.set(px, py, pz)
      local.compose(v, Q[i], this.bigHeads && i === BONE.head ? huge : one)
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
    const held = h.lifted.thing
    const blink = h.dead || (h.clock + h.id * 1.7) % 3.9 < 0.13
    d[o + (PAL + SLOTS) * 4] =
      (h.helmet ? h.look.wear & ~(PIECE.cap | PIECE.crop | PIECE.bob | PIECE.glasses) : h.look.wear) |
      (h.armed && h.tilt < 0.5 && !h.mount ? PIECE.gun : 0) |
      (blink ? PIECE.lids : 0) |
      (h.helmet ? PIECE.helmet : 0) |
      (held ? PIECE[held] : 0)
  }
}
