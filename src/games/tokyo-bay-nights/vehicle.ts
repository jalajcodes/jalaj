import * as THREE from 'three/webgpu'
import { LAYER, Physics, RAPIER, STEP, WATER_Y, clamp, damp, groups } from './core'
import { Batch } from './geo'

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
}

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
      [2.15, 0.78],
      [2.3, 0.58],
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
      [0.4, 0.74],
      [1.9, 0.56],
      [2.2, 0.4],
    ],
    cabin: [
      [-1.6, 0.84],
      [-0.6, 1.14],
      [0.1, 1.15],
      [1.15, 0.68],
    ],
    paints: ['#e8a013', '#b32418', '#0f7d83', '#e9ebe8'],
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
      [2.15, 0.8],
      [2.3, 0.58],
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
      [2.2, 0.8],
      [2.35, 0.58],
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
export const TRAFFIC_MIX = ['kei', 'kei', 'kei', 'sedan', 'sedan', 'taxi', 'taxi', 'van', 'coupe', 'sport']

function extrude(points: THREE.Shape, width: number, bevel: number) {
  const g = new THREE.ExtrudeGeometry(points, {
    depth: width - bevel * 2,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 8,
  })
  return g.translate(0, 0, -(width / 2 - bevel)).rotateY(-Math.PI / 2)
}

function squeeze(g: THREE.BufferGeometry, y0: number, y1: number, k: number) {
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - k * clamp((p.getY(i) - y0) / (y1 - y0), 0, 1)))
  g.computeVertexNormals()
  return g
}

interface Geo {
  paint: THREE.BufferGeometry
  trim: THREE.BufferGeometry
  head: THREE.BufferGeometry
  tail: THREE.BufferGeometry
  wheel: THREE.BufferGeometry
}
const cache = new Map<string, Geo>()

function geometry(s: Spec): Geo {
  const hit = cache.get(s.id)
  if (hit) return hit
  const yb = 0.3
  const R = s.r + 0.07
  const shape = new THREE.Shape()
  shape.moveTo(-s.L / 2, yb + 0.12)
  s.body.forEach(([z, y]) => shape.lineTo(z, y))
  shape.lineTo(s.L / 2 - 0.04, yb)
  for (const z of [s.base / 2, -s.base / 2]) {
    shape.lineTo(z + R, yb)
    shape.absarc(z, yb, R, 0, Math.PI, false)
  }
  shape.lineTo(-s.L / 2 + 0.05, yb)
  const cab = new THREE.Shape(s.cabin.map(([z, y]) => new THREE.Vector2(z, y)))
  const beltY = s.cabin[0][1]
  const roofY = Math.max(...s.cabin.map((c) => c[1]))
  const paint = new Batch()
  paint.add(extrude(shape, s.W, 0.05), '#fff')
  const rz0 = s.cabin[1][0]
  const rz1 = s.cabin[2][0]
  const roofW = (s.W - 0.12) * (1 - s.taper)
  paint.box('#fff', 0, roofY + 0.06, (rz0 + rz1) / 2, roofW, 0.07, rz1 - rz0 + 0.12)
  const post = (z0: number, y0: number, z1: number, y1: number) => {
    const len = Math.hypot(z1 - z0, y1 - y0)
    for (const side of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.07, 0.1, len).rotateX(-Math.atan2(y1 - y0, z1 - z0))
      const xm = ((s.W - 0.12) / 2) * (1 - s.taper / 2) + 0.01
      paint.add(g, '#fff', side * xm, (y0 + y1) / 2, (z0 + z1) / 2)
    }
  }
  post(s.cabin[3][0], beltY, rz1, roofY)
  post(s.cabin[0][0], beltY, rz0, roofY)
  const mid = (rz0 + rz1) / 2 - 0.05
  post(mid - 0.02, beltY, mid + 0.02, roofY)

  const t = new Batch()
  t.add(squeeze(extrude(cab, s.W - 0.12, 0.04), beltY, roofY, s.taper), '#141c21')
  const front = s.L / 2
  t.box('#1a1f21', 0, 0.42, front - 0.03, s.W - 0.16, 0.2, 0.14)
  t.box('#1a1f21', 0, 0.42, -front + 0.03, s.W - 0.16, 0.2, 0.14)
  t.box('#e9e7dd', 0, 0.5, front + 0.05, 0.36, 0.17, 0.02)
  t.box('#e9e7dd', 0, 0.56, -front - 0.02, 0.36, 0.17, 0.02)
  t.box('#15191b', 0, 0.3, 0, s.W - 0.2, 0.1, s.L - 0.5)
  for (const side of [-1, 1])
    t.box('#22282a', side * (s.W / 2 + 0.07), beltY + 0.08, s.cabin[3][0] - 0.35, 0.18, 0.13, 0.1)
  if (s.id === 'police') {
    for (const side of [-1, 1]) t.box('#15191c', side * (s.W / 2 + 0.005), 0.62, 0, 0.02, 0.36, s.base - 2 * R - 0.06)
    t.box('#15191c', 0, 0.9, 1.65, s.W - 0.3, 0.02, 0.9)
    t.box('#e9ebe8', 0, roofY + 0.13, -0.3, 1.2, 0.07, 0.26)
  }
  if (s.id === 'taxi') t.box('#f6ecc9', 0, roofY + 0.19, -0.25, 0.5, 0.2, 0.2)
  if (s.id === 'sport' || s.id === 'coupe') {
    t.box('#1b2022', 0, s.body[0][1] + 0.24, -front + 0.2, s.W - 0.2, 0.05, 0.3)
    for (const x of [-0.6, 0.6]) t.box('#1b2022', x, s.body[0][1] + 0.12, -front + 0.2, 0.06, 0.24, 0.14)
  }

  const nose = s.body.at(-1)!
  const hd = new Batch()
  const tl = new Batch()
  for (const x of [-1, 1]) {
    hd.box('#fff', x * (s.W / 2 - 0.27), nose[1] + 0.07, front - 0.02, 0.38, 0.13, 0.16)
    tl.box('#fff', x * (s.W / 2 - 0.25), s.body[0][1] - 0.14, -front - 0.02, 0.4, 0.14, 0.1)
  }
  const w = new Batch()
  w.add(new THREE.CylinderGeometry(s.r, s.r, 0.22, 16).rotateZ(Math.PI / 2), '#15181a')
  w.add(new THREE.CylinderGeometry(s.r * 0.62, s.r * 0.62, 0.235, 10).rotateZ(Math.PI / 2), '#a9b0b1')
  for (let k = 0; k < 5; k++)
    w.parts.push(
      new Batch()
        .box('#4d5557', 0, 0, 0, 0.245, s.r * 1.1, 0.05)
        .geometry()
        .rotateX((k / 5) * Math.PI),
    )
  const out = {
    paint: paint.geometry(),
    trim: t.geometry(),
    head: hd.geometry(),
    tail: tl.geometry(),
    wheel: w.geometry(),
  }
  out.paint.deleteAttribute('color')
  cache.set(s.id, out)
  return out
}

const trimMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.25 })
const wheelMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7 })
export const headMat = new THREE.MeshBasicNodeMaterial({ color: '#fff2d8' })
export const tailMat = new THREE.MeshBasicNodeMaterial({ color: '#7d1710' })
const brakeMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(3.2, 0.25, 0.12) })
const barOn = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(5, 0.15, 0.1) })
const barOff = new THREE.MeshBasicNodeMaterial({ color: '#6d1410' })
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
  body: RAPIER.RigidBody
  group = new THREE.Group()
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
  private still = 0
  lastVel = new THREE.Vector3()
  private wheels: { m: THREE.Mesh; x: number; z: number; y: number; spin: number; front: boolean }[] = []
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
            y: (m / 12) * (s.W * s.W + s.L * s.L),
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
    this.paintMat = new THREE.MeshStandardNodeMaterial({ color: this.color, roughness: 0.32, metalness: 0.28 })
    const add = (g: THREE.BufferGeometry, mat: THREE.Material, cast = true) => {
      const o = new THREE.Mesh(g, mat)
      o.castShadow = cast
      o.receiveShadow = cast
      this.group.add(o)
      return o
    }
    add(geo.paint, this.paintMat)
    add(geo.trim, trimMat)
    add(geo.head, headMat, false)
    this.tail = add(geo.tail, tailMat, false)
    for (const front of [true, false])
      for (const side of [-1, 1])
        this.wheels.push({
          m: add(geo.wheel, wheelMat),
          x: side * (s.W / 2 - 0.14),
          z: (front ? 1 : -1) * (s.base / 2),
          y: s.r,
          spin: 0,
          front,
        })
    if (s.id === 'police')
      for (const side of [-1, 1]) {
        const b = add(barGeo, barOff, false)
        b.position.set(side * 0.32, roof + 0.23, -0.3)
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
    const maxSteer = 0.62 / (1 + v * (0.055 - mod.handling * 0.006))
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
      const load = clamp(33 * m * (max - toi) - 3 * m * vUp, 0, m * 22)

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
        const top = throttle < 0 ? 11 : s.top * (1 + mod.engine * 0.06)
        drive = throttle * m * 0.25 * s.acc * (1 + mod.engine * 0.13) * dt * Math.max(0, 1 - (v / top) ** 2.2)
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

  right() {
    this.flipped = 0
    this.body.setTranslation({ x: this.pos.x, y: this.pos.y + 1, z: this.pos.z }, true)
    this.body.setRotation({ x: 0, y: Math.sin(this.yaw / 2), z: 0, w: Math.cos(this.yaw / 2) }, true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  }

  render(alpha: number, time: number) {
    this.group.position.lerpVectors(this.prevPos, this.pos, alpha)
    this.group.quaternion.slerpQuaternions(this.prevQuat, this.quat, alpha)
    for (const w of this.wheels) {
      w.m.position.set(w.x, w.y, w.z)
      w.m.rotation.set(w.spin, w.front ? this.steerNow : 0, 0, 'YXZ')
    }
    const braking = this.driver !== 'none' && ((this.throttle < 0 && this.speed > 0.5) || this.handbrake)
    this.tail.material = braking ? brakeMat : tailMat
    this.bars.forEach((b, i) => (b.material = this.siren && Math.floor(time * 7) % 2 === i ? barOn : barOff))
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
