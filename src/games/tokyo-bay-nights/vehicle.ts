import * as THREE from 'three/webgpu'
import { attribute, select } from 'three/tsl'
import { LAYER, Physics, RAPIER, STEP, WATER_Y, clamp, damp, groups, lerp } from './core'
import { SEATS, bikeBody, type BikeKind } from './bikebody'
import { HELMS, boatBody, type BoatKind } from './boatbody'
import { carBody, type CarGeo } from './carbody'
import { Human, type Seat } from './humans'

export interface Spec {
  id: string
  name: string
  L: number
  W: number
  base: number
  r: number
  mass: number
  top: number
  acc: number
  grip: number
  body: [number, number][]
  cabin: [number, number][]
  taper: number
  paints: string[]
  value: number
  /** Low nose, wide arches and a sporty wheel design. */
  sporty?: boolean
  /** Height of the rear wing above the boot. */
  wing?: number
  stripe?: string
  bike?: BikeKind
  boat?: BoatKind
}
/** Whether the driver sits out in the open, where everyone can see them. */
export const openTop = (s: Spec) => !!(s.bike || s.boat)

export const SPECS: Record<string, Spec> = {
  kei: {
    id: 'kei',
    name: 'Mame 660',
    L: 3.4,
    W: 1.5,
    base: 2.4,
    r: 0.29,
    mass: 800,
    top: 27,
    acc: 7,
    grip: 2,
    value: 120,
    taper: 0.1,
    body: [
      [-1.7, 0.95],
      [1.05, 0.98],
      [1.55, 0.86],
      [1.7, 0.6],
    ],
    cabin: [
      [-1.64, 0.9],
      [-1.55, 1.66],
      [0.7, 1.68],
      [1.2, 0.92],
    ],
    paints: ['#e8d9b8', '#9cc5c1', '#e2a49a', '#f0efe8', '#7e8f6d'],
  },
  sedan: {
    id: 'sedan',
    name: 'Hinode',
    L: 4.6,
    W: 1.8,
    base: 2.75,
    r: 0.33,
    mass: 1350,
    top: 37,
    acc: 8.5,
    grip: 2.15,
    value: 260,
    taper: 0.17,
    body: [
      [-2.3, 0.86],
      [-1.3, 0.94],
      [0.95, 0.94],
      [2.1, 0.83],
      [2.3, 0.7],
    ],
    cabin: [
      [-1.65, 0.9],
      [-0.95, 1.4],
      [0.35, 1.43],
      [1.2, 0.9],
    ],
    paints: ['#d9dbd8', '#2b3236', '#6e8791', '#7b2f2a', '#b9b3a4', '#24455c'],
  },
  coupe: {
    id: 'coupe',
    sporty: true,
    wing: 0.09,
    name: 'Tsubame GT',
    L: 4.4,
    W: 1.82,
    base: 2.6,
    r: 0.34,
    mass: 1250,
    top: 46,
    acc: 11.5,
    grip: 2.3,
    value: 620,
    taper: 0.2,
    body: [
      [-2.2, 0.88],
      [-1.4, 0.9],
      [0.7, 0.84],
      [2, 0.66],
      [2.2, 0.48],
    ],
    cabin: [
      [-1.75, 0.86],
      [-0.75, 1.25],
      [0.05, 1.27],
      [0.95, 0.8],
    ],
    paints: ['#d9502e', '#f0efe9', '#1f5f8b', '#e0a526', '#262a2d'],
  },
  sport: {
    id: 'sport',
    sporty: true,
    wing: 0.12,
    name: 'Hayate R',
    L: 4.4,
    W: 1.94,
    base: 2.65,
    r: 0.35,
    mass: 1200,
    top: 56,
    acc: 15,
    grip: 2.6,
    value: 1500,
    taper: 0.22,
    body: [
      [-2.2, 0.86],
      [-1.5, 0.88],
      [0.4, 0.78],
      [1.5, 0.68],
      [2.2, 0.45],
    ],
    cabin: [
      [-1.6, 0.84],
      [-0.6, 1.14],
      [0.1, 1.15],
      [1.15, 0.68],
    ],
    paints: ['#e8a013', '#b32418', '#0f7d83', '#e9ebe8'],
  },
  roadster: {
    id: 'roadster',
    name: 'Kaze S',
    L: 3.95,
    W: 1.74,
    base: 2.35,
    r: 0.32,
    mass: 980,
    top: 48,
    acc: 12.5,
    grip: 2.65,
    value: 780,
    taper: 0.24,
    sporty: true,
    body: [
      [-1.98, 0.8],
      [-1.35, 0.86],
      [0.35, 0.82],
      [1.6, 0.68],
      [1.98, 0.5],
    ],
    cabin: [
      [-1.05, 0.83],
      [-0.6, 1.17],
      [-0.1, 1.2],
      [0.6, 0.8],
    ],
    paints: ['#b32418', '#2f6b57', '#e9ebe8', '#3c6fa8'],
  },
  muscle: {
    id: 'muscle',
    name: 'Oni 390',
    L: 4.75,
    W: 1.92,
    base: 2.8,
    r: 0.36,
    mass: 1500,
    top: 53,
    acc: 14.5,
    grip: 2.2,
    value: 1100,
    taper: 0.2,
    sporty: true,
    stripe: '#f0efe9',
    body: [
      [-2.38, 0.92],
      [-1.6, 0.98],
      [0.5, 0.94],
      [2.1, 0.86],
      [2.38, 0.66],
    ],
    cabin: [
      [-2, 0.93],
      [-0.85, 1.32],
      [-0.1, 1.34],
      [0.65, 0.92],
    ],
    paints: ['#1c2a42', '#6d1f1c', '#262a2d', '#c96a1e'],
  },
  hyper: {
    id: 'hyper',
    name: 'Ryusei X',
    L: 4.55,
    W: 2,
    base: 2.7,
    r: 0.34,
    mass: 1180,
    top: 63,
    acc: 18,
    grip: 2.85,
    value: 2600,
    taper: 0.3,
    sporty: true,
    wing: 0.13,
    body: [
      [-2.28, 0.82],
      [-1.4, 0.86],
      [0.2, 0.78],
      [1.4, 0.7],
      [2.28, 0.48],
    ],
    cabin: [
      [-1.75, 0.84],
      [-0.45, 1.12],
      [0.2, 1.13],
      [1.2, 0.73],
    ],
    paints: ['#4fb3b8', '#e0a526', '#e9ebe8', '#5a2f8a'],
  },
  van: {
    id: 'van',
    name: 'Hakobi van',
    L: 4.8,
    W: 1.86,
    base: 2.8,
    r: 0.33,
    mass: 1800,
    top: 31,
    acc: 6.6,
    grip: 1.9,
    value: 300,
    taper: 0.06,
    body: [
      [-2.4, 1.15],
      [1.7, 1.12],
      [2.3, 0.9],
      [2.4, 0.55],
    ],
    cabin: [
      [-2.36, 1.1],
      [-2.3, 1.98],
      [1.15, 2],
      [1.95, 1.08],
    ],
    paints: ['#eceae2', '#c9cfd0', '#4b6d7d'],
  },
  taxi: {
    id: 'taxi',
    name: 'Minato taxi',
    L: 4.6,
    W: 1.78,
    base: 2.75,
    r: 0.33,
    mass: 1350,
    top: 36,
    acc: 8.5,
    grip: 2.1,
    value: 280,
    taper: 0.14,
    body: [
      [-2.3, 0.9],
      [-1.4, 0.96],
      [1, 0.96],
      [2.1, 0.85],
      [2.3, 0.72],
    ],
    cabin: [
      [-1.7, 0.92],
      [-1.1, 1.5],
      [0.5, 1.53],
      [1.3, 0.92],
    ],
    paints: ['#1f6a4d', '#e0a526'],
  },
  police: {
    id: 'police',
    name: 'Patrol car',
    L: 4.7,
    W: 1.84,
    base: 2.8,
    r: 0.34,
    mass: 1550,
    top: 45,
    acc: 11.5,
    grip: 2.35,
    value: 500,
    taper: 0.17,
    body: [
      [-2.35, 0.88],
      [-1.35, 0.95],
      [1, 0.95],
      [2.15, 0.85],
      [2.35, 0.72],
    ],
    cabin: [
      [-1.7, 0.92],
      [-1, 1.42],
      [0.4, 1.45],
      [1.25, 0.92],
    ],
    paints: ['#eef0ec'],
  },
}
const bike = (
  id: string,
  kind: BikeKind,
  name: string,
  rest: Pick<Spec, 'L' | 'base' | 'r' | 'mass' | 'top' | 'acc' | 'grip' | 'value' | 'paints'>,
): Spec => ({
  id,
  name,
  bike: kind,
  W: 0.7,
  taper: 0,
  body: [],
  // Only the height of the seat and tank matters here: it sets the size of the solid body.
  cabin: [
    [-0.5, 0.8],
    [-0.35, 0.95],
    [0.2, 0.95],
    [0.35, 0.8],
  ],
  ...rest,
})
Object.assign(SPECS, {
  scooter: bike('scooter', 'scooter', 'Koma 50', {
    L: 1.8,
    base: 1.26,
    r: 0.235,
    mass: 190,
    top: 22,
    acc: 7.5,
    grip: 2.1,
    value: 60,
    paints: ['#e8d9b8', '#9cc5c1', '#b32418', '#f0efe8', '#59704f'],
  }),
  naked: bike('naked', 'naked', 'Tombo 400', {
    L: 2.05,
    base: 1.42,
    r: 0.31,
    mass: 260,
    top: 47,
    acc: 14,
    grip: 2.45,
    value: 420,
    paints: ['#1f5f8b', '#b32418', '#262a2d', '#c99a3a'],
  }),
  superbike: bike('superbike', 'super', 'Raiden RR', {
    L: 2.05,
    base: 1.42,
    r: 0.31,
    mass: 280,
    top: 60,
    acc: 20,
    grip: 2.7,
    value: 1300,
    paints: ['#b32418', '#1f5f8b', '#e9ebe8', '#2f6b57'],
  }),
})
const boat = (
  id: BoatKind,
  name: string,
  deck: number,
  rest: Omit<Spec, 'id' | 'name' | 'boat' | 'base' | 'r' | 'grip' | 'body' | 'cabin' | 'taper'>,
): Spec => ({
  id,
  name,
  boat: id,
  base: rest.L * 0.7,
  r: 0.3,
  grip: 1,
  taper: 0,
  body: [
    [-rest.L / 2, deck],
    [rest.L / 2, deck],
  ],
  cabin: [
    [-rest.L * 0.35, deck],
    [-rest.L * 0.34, deck + 0.3],
    [rest.L * 0.05, deck + 0.3],
    [rest.L * 0.06, deck],
  ],
  ...rest,
})
Object.assign(SPECS, {
  runabout: boat('runabout', 'Umineko 24', 1, {
    L: 6.4,
    W: 2.3,
    mass: 1200,
    top: 31,
    acc: 9,
    value: 900,
    paints: ['#b32418', '#1f5f8b', '#e9ebe8', '#2f6b57'],
  }),
  jetski: boat('jetski', 'Tobiuo', 0.72, {
    L: 3,
    W: 1.1,
    mass: 380,
    top: 28,
    acc: 12,
    value: 350,
    paints: ['#e0a526', '#d9502e', '#4fb3b8'],
  }),
  trawler: boat('trawler', 'Kujira Maru', 1.6, {
    L: 9.2,
    W: 3.2,
    mass: 4200,
    top: 14,
    acc: 4,
    value: 1200,
    paints: ['#e9ebe8', '#2a5f86'],
  }),
})
/** Bikes too slow for the expressway stay on the streets. */
export const fast = (id: string) => SPECS[id].top > 25

export const TRAFFIC_MIX = [
  ...['kei', 'kei', 'kei', 'kei', 'sedan', 'sedan', 'sedan', 'taxi', 'taxi', 'taxi', 'van', 'van'],
  ...['coupe', 'coupe', 'sport', 'roadster', 'muscle', 'hyper'],
  ...['scooter', 'scooter', 'naked', 'naked', 'superbike'],
]

const cache = new Map<string, CarGeo>()
export function geometry(s: Spec) {
  let g = cache.get(s.id)
  if (!g) cache.set(s.id, (g = s.bike ? bikeBody(s, s.bike) : s.boat ? boatBody(s, s.boat) : carBody(s)))
  return g
}

/** Where the wheels are drawn: two in line for a bike, two a side for a car. */
export const wheelSpots = (s: Spec) =>
  s.bike
    ? [1, -1].map((end) => ({ x: 0, z: (end * s.base) / 2 }))
    : [1, -1].flatMap((end) => [-1, 1].map((side) => ({ x: side * (s.W / 2 - 0.14), z: (end * s.base) / 2 })))

/** The driver's seat of a car, on whichever side they get in, or the saddle of a bike. */
export function seatOf(s: Spec): Seat {
  if (s.bike) return SEATS[s.bike]
  if (s.boat) return HELMS[s.boat]
  const roof = Math.max(...s.cabin.map((c) => c[1]))
  const hip = Math.max(0.24, roof - 1.04)
  return { hip: [hip, 0], hands: [0.17, hip + 0.38, 0.44], feet: [0.12, 0.2, 0.62], lean: -0.22 }
}

const trimMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.3 })
// The near-black inside the wheel arches must not shine like the glass that shares this material.
trimMat.roughnessNode = select((attribute('color', 'vec3') as any).x.lessThan(0.0045), 1, 0.2) as any
const wheelMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 })
export const headMat = new THREE.MeshBasicNodeMaterial({ color: '#fff2d8' })
export const tailMat = new THREE.MeshBasicNodeMaterial({ color: '#7d1710' })
const brakeMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(3.2, 0.25, 0.12) })
const barOn = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(5, 0.15, 0.1) })
const barOff = new THREE.MeshBasicNodeMaterial({ color: '#6d1410' })
const gapMat = new THREE.MeshBasicNodeMaterial({ vertexColors: true })
const barGeo = new THREE.BoxGeometry(0.56, 0.16, 0.24)

const tmp = new THREE.Vector3()
const q0 = new THREE.Quaternion()

export interface Tune {
  engine: number
  tyres: number
  handling: number
}

export class Vehicle {
  /** Road wetness from 0 to 1, shared by every car. */
  static wet = 0
  tune: Tune = { engine: 0, tyres: 0, handling: 0 }
  turbo = false
  body: RAPIER.RigidBody
  group = new THREE.Group()
  /** Holds everything that is drawn. On a bike it leans over while the physics body stays upright. */
  private frame = new THREE.Group()
  private fork: THREE.Mesh | null = null
  /** How far forward the steering turns about. */
  private headstock = 0
  lean = 0
  private leanWas = 0
  /** Lying on its side after throwing its rider. */
  fallen = false
  /** Whoever is riding a bike in traffic. */
  rider: Human | null = null
  /** Somebody local is still at the wheel, waiting to be thrown out. */
  taken = false
  private doors: ({ hinge: THREE.Group; gap: THREE.Mesh; open: number; hold: number } | undefined)[] = []
  private clock = 0
  pos = new THREE.Vector3()
  vel = new THREE.Vector3()
  ang = new THREE.Vector3()
  quat = new THREE.Quaternion()
  fwd = new THREE.Vector3(0, 0, 1)
  left = new THREE.Vector3(1, 0, 0)
  up = new THREE.Vector3(0, 1, 0)
  prevPos = new THREE.Vector3()
  prevQuat = new THREE.Quaternion()
  speed = 0
  yaw = 0
  throttle = 0
  steer = 0
  handbrake = false
  slip = 0
  grounded = 0
  health = 100
  burning = 0
  wrecked = false
  sunk = false
  impact = 0
  siren = false
  driver: 'none' | 'player' | 'ai' = 'none'
  pinned = false
  parkingId = -1
  age = 0
  flipped = 0
  color: string
  private steerNow = 0
  private steerWas = 0
  private still = 0
  lastVel = new THREE.Vector3()
  private wheels: {
    m: THREE.Mesh | null
    x: number
    z: number
    y: number
    spin: number
    wasY: number
    wasSpin: number
    len: number
    front: boolean
  }[] = []
  private tail: THREE.Mesh
  private bars: THREE.Mesh[] = []
  private paintMat: THREE.MeshStandardNodeMaterial

  constructor(
    private phys: Physics,
    private scene: THREE.Scene,
    public spec: Spec,
    x: number,
    y: number,
    z: number,
    yaw: number,
    color?: string,
  ) {
    const s = spec
    this.color = color ?? s.paints[Math.floor(Math.random() * s.paints.length)]
    const w = phys.world
    const m = s.mass
    const h = 1.3
    this.body = w.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
        .setAdditionalMassProperties(
          m,
          { x: 0, y: 0.42, z: 0 },
          {
            x: (m / 12) * (h * h + s.L * s.L),
            y: (m / 12) * (s.W * s.W + s.L * s.L) * (s.bike ? 1.7 : 1),
            z: (m / 12) * (h * h + s.W * s.W) * 1.6,
          },
          { x: 0, y: 0, z: 0, w: 1 },
        )
        .setLinearDamping(0.02)
        .setAngularDamping(0.6)
        .setCcdEnabled(true),
    )
    const g = groups(LAYER.CAR, LAYER.WORLD | LAYER.CAR | LAYER.PROP)
    const belt = s.cabin[0][1]
    const roof = Math.max(...s.cabin.map((c) => c[1]))
    w.createCollider(
      RAPIER.ColliderDesc.roundCuboid(s.W / 2 - 0.1, (belt - 0.32) / 2 - 0.1, s.L / 2 - 0.1, 0.1)
        .setTranslation(0, (belt + 0.32) / 2, 0)
        .setDensity(0)
        .setFriction(0.25)
        .setRestitution(0.12)
        .setCollisionGroups(g),
      this.body,
    )
    w.createCollider(
      RAPIER.ColliderDesc.cuboid((s.W / 2) * 0.82, (roof - belt) / 2, (s.cabin[2][0] - s.cabin[1][0]) / 2 + 0.2)
        .setTranslation(0, (roof + belt) / 2, (s.cabin[1][0] + s.cabin[2][0]) / 2)
        .setDensity(0)
        .setFriction(0.4)
        .setCollisionGroups(g),
      this.body,
    )
    const geo = geometry(s)
    this.paintMat = new THREE.MeshStandardNodeMaterial({ color: this.color, roughness: 0.3, metalness: 0.2 })
    const add = (g: THREE.BufferGeometry, mat: THREE.Material, cast = true) => {
      const o = new THREE.Mesh(g, mat)
      o.castShadow = cast
      o.receiveShadow = cast
      this.frame.add(o)
      return o
    }
    add(geo.paint, this.paintMat)
    add(geo.trim, trimMat)
    add(geo.head, headMat, false)
    this.tail = add(geo.tail, tailMat, false)
    if (geo.fork) this.fork = add(geo.fork, trimMat)
    if (s.bike) {
      this.headstock = SEATS[s.bike].hands[2]
      this.lean = this.leanWas = 0.16
    }
    this.group.add(this.frame)
    for (const front of s.boat ? [] : [true, false])
      for (const side of [-1, 1])
        this.wheels.push({
          // A bike stands on four points like a car, which keeps it steady, but only two are drawn.
          m: s.bike && side < 0 ? null : add(geo.wheel, wheelMat),
          x: s.bike ? side * 0.3 : side * (s.W / 2 - 0.14),
          z: (front ? 1 : -1) * (s.base / 2),
          y: s.r,
          spin: 0,
          wasY: s.r,
          wasSpin: 0,
          len: s.r + 0.3,
          front,
        })
    if (s.id === 'police')
      for (const side of [-1, 1]) {
        const b = add(barGeo, barOff, false)
        b.position.set(side * 0.32, roof + 0.2, -0.3)
        this.bars.push(b)
      }
    scene.add(this.group)
    this.read()
    this.prevPos.copy(this.pos)
    this.prevQuat.copy(this.quat)
  }

  repaint(c: string) {
    this.color = c
    this.paintMat.color.set(c)
  }

  place(x: number, y: number, z: number, yaw: number) {
    this.body.setTranslation({ x, y, z }, true)
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    this.read()
    this.prevPos.copy(this.pos)
    this.prevQuat.copy(this.quat)
    this.lastVel.set(0, 0, 0)
    this.throttle = this.steer = this.flipped = 0
    this.handbrake = false
  }

  read() {
    const t = this.body.translation()
    const r = this.body.rotation()
    const v = this.body.linvel()
    const a = this.body.angvel()
    this.pos.set(t.x, t.y, t.z)
    this.quat.set(r.x, r.y, r.z, r.w)
    this.vel.set(v.x, v.y, v.z)
    this.ang.set(a.x, a.y, a.z)
    this.fwd.set(0, 0, 1).applyQuaternion(this.quat)
    this.left.set(1, 0, 0).applyQuaternion(this.quat)
    this.up.set(0, 1, 0).applyQuaternion(this.quat)
    this.speed = this.vel.dot(this.fwd)
    this.yaw = Math.atan2(this.fwd.x, this.fwd.z)
  }

  local(p: THREE.Vector3, out: THREE.Vector3) {
    return out.copy(p).sub(this.pos).applyQuaternion(q0.copy(this.quat).invert())
  }

  step() {
    const dt = STEP
    this.prevPos.copy(this.pos)
    this.prevQuat.copy(this.quat)
    this.impact = 0
    this.steerWas = this.steerNow
    this.leanWas = this.lean
    for (const w of this.wheels) {
      w.wasY = w.y
      w.wasSpin = w.spin
    }
    if (this.body.isSleeping() && this.driver === 'none') return
    this.lastVel.copy(this.vel)
    this.read()
    const jump = tmp.copy(this.vel).sub(this.lastVel).length()
    if (jump > 2.2 && this.age > 0.7) this.impact = jump
    this.age += dt

    const s = this.spec
    const m = s.mass
    const dead = this.wrecked || this.sunk
    const throttle = dead ? 0 : this.throttle
    const v = Math.abs(this.speed)
    const mod = this.tune
    if (s.boat) return this.sail(throttle)
    const maxSteer = (0.62 / (1 + v * (0.055 - mod.handling * 0.006))) * (s.bike ? 0.62 : 1)
    if (s.bike) this.balance(dt)
    this.steerNow = damp(this.steerNow, clamp(this.steer, -1, 1) * maxSteer, 9 + mod.handling * 1.5, dt)
    const hold = s.grip * (1 + mod.tyres * 0.08) * (1 - Vehicle.wet * (0.24 - mod.tyres * 0.05))
    this.grounded = 0
    this.slip = 0
    const parked = this.driver === 'none'
    const drop = 0.12
    for (const w of this.wheels) {
      const y0 = s.r + 0.3
      const o = tmp.set(w.x, y0, w.z).applyQuaternion(this.quat).add(this.pos)
      const ox = o.x,
        oy = o.y,
        oz = o.z
      const max = y0 + drop
      const hit = this.phys.cast(ox, oy, oz, -this.up.x, -this.up.y, -this.up.z, max, LAYER.WORLD)
      const toi = hit ? hit.timeOfImpact : max
      w.y = damp(w.y, y0 - toi + s.r, 30, dt)
      // Easing the spring length turns a kerb's hard edge into a short ramp.
      w.len = hit ? damp(w.len, toi, 38, dt) : max
      if (!hit) {
        w.spin += (this.speed / s.r) * dt
        continue
      }
      this.grounded++
      const cx = ox - this.up.x * toi,
        cy = oy - this.up.y * toi,
        cz = oz - this.up.z * toi
      const rx = cx - this.pos.x,
        ry = cy - this.pos.y,
        rz = cz - this.pos.z
      const pvx = this.vel.x + this.ang.y * rz - this.ang.z * ry
      const pvy = this.vel.y + this.ang.z * rx - this.ang.x * rz
      const pvz = this.vel.z + this.ang.x * ry - this.ang.y * rx
      const vUp = pvx * this.up.x + pvy * this.up.y + pvz * this.up.z
      const load = clamp(33 * m * (max - w.len) - 4.3 * m * vUp, 0, m * 22)

      const a = w.front ? this.steerNow : 0
      const ca = Math.cos(a),
        sa = Math.sin(a)
      const fx = this.fwd.x * ca + this.left.x * sa,
        fy = this.fwd.y * ca + this.left.y * sa,
        fz = this.fwd.z * ca + this.left.z * sa
      const lx = this.left.x * ca - this.fwd.x * sa,
        ly = this.left.y * ca - this.fwd.y * sa,
        lz = this.left.z * ca - this.fwd.z * sa
      const vl = pvx * lx + pvy * ly + pvz * lz
      const vf = pvx * fx + pvy * fy + pvz * fz

      const lock = this.handbrake && !w.front
      const grip = hold * (lock ? 0.42 : 1)
      let side = -vl * m * 0.25 * (w.front ? 0.5 : 0.42)
      const cap = grip * Math.max(load, m * 2) * dt
      if (Math.abs(side) > cap) {
        side = Math.sign(side) * cap
        this.slip = Math.max(this.slip, Math.min(1, Math.abs(vl) / 7))
      }
      let drive = 0
      if (parked || (dead && v < 3) || (Math.abs(throttle) < 0.02 && v < 0.6)) drive = -vf * m * 0.25 * 0.35
      else if (throttle !== 0 && Math.sign(throttle) !== Math.sign(vf) && Math.abs(vf) > 1)
        drive = Math.sign(throttle) * Math.abs(throttle) * m * 0.25 * (17 + mod.handling * 2) * dt
      else {
        const top = throttle < 0 ? 11 : s.top * (1 + mod.engine * 0.06) * (this.turbo ? 1.4 : 1)
        drive =
          throttle *
          m *
          0.25 *
          s.acc *
          (1 + mod.engine * 0.13) *
          (this.turbo ? 1.8 : 1) *
          dt *
          Math.max(0, 1 - (v / top) ** 2.2)
        drive -= vf * m * 0.25 * (throttle ? 0.0012 : 0.007)
      }
      if (lock) {
        drive = -Math.sign(vf) * Math.min(Math.abs(vf) * m * 0.1, m * 0.25 * 6 * dt)
        if (v > 5) this.slip = Math.max(this.slip, 0.7)
      }
      const lift = 0.28
      this.body.applyImpulseAtPoint(
        {
          x: this.up.x * load * dt + lx * side + fx * drive,
          y: this.up.y * load * dt + ly * side + fy * drive,
          z: this.up.z * load * dt + lz * side + fz * drive,
        },
        { x: cx + this.up.x * lift, y: cy + this.up.y * lift, z: cz + this.up.z * lift },
        true,
      )
      w.spin += (lock ? 0 : vf / s.r) * dt
    }

    if (this.grounded < 2 && this.driver === 'player') {
      const k = m * 1.4 * dt
      this.body.applyTorqueImpulse(
        { x: this.left.x * throttle * k, y: this.steer * k * 1.5, z: this.left.z * throttle * k },
        true,
      )
    }
    this.flipped = this.up.y < 0.25 && this.vel.lengthSq() < 4 ? this.flipped + dt : 0
    if (this.flipped > 1.6 && !this.wrecked) this.right()

    if (this.pos.y < WATER_Y - 0.2) {
      this.sunk = true
      this.body.applyImpulse(
        { x: -this.vel.x * m * 0.03, y: m * dt * 11 - this.vel.y * m * 0.05, z: -this.vel.z * m * 0.03 },
        true,
      )
    }
    if (parked && v < 0.08 && this.vel.lengthSq() < 0.02 && this.grounded === 4) {
      if (++this.still > 30) this.body.sleep()
    } else this.still = 0
  }

  /** Floats on four corners of the hull, pushed along from the stern. */
  private sail(throttle: number) {
    const dt = STEP
    const s = this.spec
    const m = s.mass
    const g = -this.phys.world.gravity.y
    const draft = s.L * 0.04 + 0.24
    const wave = (x: number, z: number) =>
      Math.sin(x * 0.22 + z * 0.13 + this.age * 1.1) * 0.07 + Math.sin(z * 0.42 - x * 0.31 + this.age * 1.6) * 0.05
    let wet = 0
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const o = tmp.set(sx * s.W * 0.38, 0, sz * s.L * 0.38).applyQuaternion(this.quat)
        const rise = this.vel.y + this.ang.z * o.x - this.ang.x * o.z
        o.add(this.pos)
        const deep = WATER_Y + wave(o.x, o.z) - o.y
        if (deep <= 0) continue
        wet++
        const lift = (this.wrecked ? 0.6 : 1) * clamp(deep / draft, 0, 2.5) * g - rise * 5
        this.body.applyImpulseAtPoint({ x: 0, y: (m / 4) * lift * dt, z: 0 }, { x: o.x, y: o.y, z: o.z }, true)
      }
    this.grounded = wet ? 4 : 0
    this.slip = 0
    if (!wet) {
      // High and dry on a beach: it can be shoved along slowly, so a boat is never stuck for good.
      if (throttle && this.pos.y < 0.6 && this.vel.lengthSq() < 9)
        this.body.setLinvel({ x: this.fwd.x * throttle * 2.5, y: this.vel.y, z: this.fwd.z * throttle * 2.5 }, true)
      return
    }
    const hold = wet / 4
    const ahead = this.vel.dot(this.fwd)
    const across = this.vel.dot(this.left)
    const moored = this.driver === 'none'
    const top = (throttle < 0 ? 6 : s.top) * (this.turbo ? 1.4 : 1)
    const push = throttle * s.acc * (this.turbo ? 1.8 : 1) * Math.max(0, 1 - (ahead / top) ** 2)
    const along = push - ahead * (moored ? 1.5 : throttle ? 0.03 : 0.35)
    const sideways = -across * (moored ? 1.5 : this.handbrake ? 0.7 : 2)
    const k = m * dt * hold
    const out = (v: number) => (Math.abs(v) > 620 ? -Math.sign(v) * (Math.abs(v) - 620) * 0.6 : 0)
    this.body.applyImpulse(
      {
        x: (this.fwd.x * along + this.left.x * sideways + out(this.pos.x)) * k,
        y: 0,
        z: (this.fwd.z * along + this.left.z * sideways + out(this.pos.z)) * k,
      },
      true,
    )
    const pace = clamp(ahead / 8, -0.5, 1)
    const turn = this.steer * (s.L > 8 ? 0.55 : 1.1) * (this.handbrake ? 1.4 : 1) * (pace + 0.3 * Math.abs(throttle))
    const roll = Math.asin(clamp(this.left.y, -1, 1))
    const pitch = Math.asin(clamp(this.fwd.y, -1, 1))
    const lean = -this.steer * clamp(ahead / s.top, 0, 1) * 0.3
    const bow = clamp(push * 0.006 + (ahead / s.top) * 0.05, -0.05, 0.12)
    const a = this.ang
    const r = ((lean - roll) * 6 - a.dot(this.fwd)) * 0.14 * hold
    const p = ((pitch - bow) * 5 - a.dot(this.left)) * 0.1 * hold
    this.body.setAngvel(
      {
        x: a.x + this.fwd.x * r + this.left.x * p,
        y: a.y + (turn - a.y) * 4 * dt * hold,
        z: a.z + this.fwd.z * r + this.left.z * p,
      },
      true,
    )
  }

  private balance(dt: number) {
    const ridden = this.driver !== 'none'
    if (ridden) {
      this.fallen = false
      const tip = Math.asin(clamp(this.left.y, -1, 1))
      const roll = this.ang.dot(this.fwd)
      const fix = (-tip * 9 - roll) * (this.up.y > 0 ? 0.35 : 1)
      const a = this.ang
      this.body.setAngvel({ x: a.x + this.fwd.x * fix, y: a.y + this.fwd.y * fix, z: a.z + this.fwd.z * fix }, true)
      this.ang.addScaledVector(this.fwd, fix)
    }
    const bend = clamp(Math.atan((this.ang.y * this.speed) / 15), -0.82, 0.82)
    const want = this.fallen ? 1.32 : ridden ? (Math.abs(this.speed) < 1 ? 0.07 : bend) : 0.16
    this.lean = damp(this.lean, want, this.fallen ? 7 : 8, dt)
    this.rider?.advance(dt)
  }

  /** Puts a person on the saddle, or takes them off. */
  carry(h: Human, on: boolean) {
    h.seat = on ? seatOf(this.spec) : null
    h.sit = on ? 1 : 0
    h.mount = on ? this.frame.matrixWorld : null
    h.helmet = on && !!this.spec.bike
    h.roll = h.prop = 0
    h.pose = 'move'
  }

  /** Opens a front door, left (1) or right (-1), which falls shut by itself after a while. */
  openDoor(side: number, hold: number) {
    const set = geometry(this.spec).doors
    if (!set) return
    const i = side > 0 ? 0 : 1
    let d = this.doors[i]
    if (!d) {
      const hinge = new THREE.Group()
      const { paint, trim, hinge: at } = set.sides[i]
      for (const [g, mat] of [
        [paint, this.paintMat],
        [trim, trimMat],
      ] as const) {
        const m = new THREE.Mesh(g, mat)
        m.castShadow = m.receiveShadow = true
        hinge.add(m)
      }
      hinge.position.set(...at)
      const gap = new THREE.Mesh(set.gaps[i], gapMat)
      hinge.visible = gap.visible = false
      this.frame.add(hinge, gap)
      d = this.doors[i] = { hinge, gap, open: 0, hold: 0 }
    }
    d.hold = hold
  }

  private swing(dt: number) {
    this.doors.forEach((d, i) => {
      if (!d) return
      d.hold -= dt
      const was = d.open
      d.open = clamp(d.open + (d.hold > 0 ? dt / 0.3 : -dt / 0.24), 0, 1)
      d.hinge.visible = d.gap.visible = d.open > 0
      const k = d.open * d.open * (3 - 2 * d.open)
      d.hinge.rotation.y = (i ? 1 : -1) * k * 1.15
      if (was > 0 && d.open === 0) this.slammed = true
    })
  }
  /** Set for one frame when a door has just shut. */
  slammed = false

  right() {
    this.flipped = 0
    this.body.setTranslation({ x: this.pos.x, y: this.pos.y + 1, z: this.pos.z }, true)
    this.body.setRotation({ x: 0, y: Math.sin(this.yaw / 2), z: 0, w: Math.cos(this.yaw / 2) }, true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  }

  render(alpha: number, time: number, eye: THREE.Vector3) {
    this.group.position.lerpVectors(this.prevPos, this.pos, alpha)
    this.group.quaternion.slerpQuaternions(this.prevQuat, this.quat, alpha)
    const passed = Math.min(0.1, time - this.clock)
    this.clock = time
    this.swing(passed)
    const geo = geometry(this.spec)
    const wheel = this.pos.distanceToSquared(eye) > 45 ** 2 ? geo.wheelFar : geo.wheel
    const turned = lerp(this.steerWas, this.steerNow, alpha)
    for (const w of this.wheels) {
      if (!w.m) continue
      w.m.geometry = wheel
      w.m.position.set(this.spec.bike ? 0 : w.x, lerp(w.wasY, w.y, alpha), w.z)
      w.m.rotation.set(lerp(w.wasSpin, w.spin, alpha), w.front ? turned * (this.spec.bike ? 1.3 : 1) : 0, 0, 'YXZ')
    }
    if (this.fork) {
      const lean = lerp(this.leanWas, this.lean, alpha)
      this.frame.rotation.z = -lean
      this.frame.position.y = this.fallen ? Math.sin(lean) * 0.24 : 0
      const z = this.headstock
      const [s, c] = [Math.sin(turned * 1.3), Math.cos(turned * 1.3)]
      this.fork.rotation.set(0, turned * 1.3, 0)
      this.fork.position.set(-s * z, 0, z * (1 - c))
      const ahead = this.spec.base / 2 - z
      const front = this.wheels.find((w) => w.m && w.front)!.m!
      front.position.x = s * ahead
      front.position.z = z + c * ahead
      this.group.updateMatrixWorld(true)
      if (this.rider) this.settle(this.rider)
    }
    if (this.spec.boat) this.group.updateMatrixWorld(true)
    const braking = this.driver !== 'none' && ((this.throttle < 0 && this.speed > 0.5) || this.handbrake)
    this.tail.material = braking ? brakeMat : tailMat
    this.bars.forEach((b, i) => (b.material = this.siren && Math.floor(time * 7) % 2 === i ? barOn : barOff))
  }

  /** Moves a rider with the bike: into the bend, down behind the screen, or with a foot on the ground. */
  settle(h: Human) {
    h.pos.copy(this.group.position)
    h.yaw = this.yaw
    h.roll = this.lean
    h.prop = damp(h.prop, this.spec.bike && Math.abs(this.speed) < 1.3 ? 1 : 0, 9, 1 / 60)
  }

  wreck() {
    this.wrecked = true
    this.health = 0
    this.siren = false
    this.paintMat.color.set('#1d1b1a')
    this.paintMat.roughness = 1
  }

  dispose() {
    this.phys.world.removeRigidBody(this.body)
    this.scene.remove(this.group)
    this.paintMat.dispose()
  }
}
