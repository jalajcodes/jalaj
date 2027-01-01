import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three/webgpu'

export { RAPIER, THREE }
export type V3 = THREE.Vector3

export const PITCH = 80
export const BLOCKS = 8
export const HALF = (PITCH * BLOCKS) / 2
export const ROAD_HALF = 8
export const LANE = 3
export const CURB = 0.16
export const WATER_Y = -1.4
export const ISLAND = { x0: -410, x1: 372, z0: -372, z1: 372, skirt: 30, depth: 9 }
export const STEP = 1 / 60
/** Wooden landing stages that reach out over the water. */
export const JETTIES = [
  { x0: -42, x1: -38, z0: 364, z1: 402 },
  { x0: 364, x1: 402, z0: -2, z1: 2 },
]

export const nodeAt = (i: number) => -HALF + i * PITCH
export const blockAt = (b: number) => -HALF + PITCH / 2 + b * PITCH

export const LAYER = { WORLD: 1, CAR: 2, PLAYER: 4, PROP: 8 }
export const groups = (member: number, filter: number) => ((member << 16) | filter) >>> 0
export const queryMask = (filter: number) => groups(0xffff, filter)

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt))
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
export const pick = <T>(a: readonly T[], r = Math.random()) => a[Math.floor(r * a.length) % a.length]
export const rand = (a: number, b: number) => a + Math.random() * (b - a)
export const dist2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz)

export function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function groundY(x: number, z: number) {
  if (Math.abs(x) < HALF && Math.abs(z) < HALF) {
    const lx = ((x + HALF) % PITCH) - PITCH / 2
    const lz = ((z + HALF) % PITCH) - PITCH / 2
    const edge = PITCH / 2 - ROAD_HALF
    return Math.abs(lx) < edge && Math.abs(lz) < edge ? CURB : 0
  }
  if (Math.abs(z) < 5 && x < ISLAND.x0 + 5 && x > -490) return 0
  if (JETTIES.some((j) => x > j.x0 && x < j.x1 && z > j.z0 && z < j.z1)) return 0
  return seabedY(x, z)
}

/** Height of the land or sea floor, ignoring the pier above it. */
export function seabedY(x: number, z: number) {
  const out = Math.max(ISLAND.x0 - x, x - ISLAND.x1, ISLAND.z0 - z, z - ISLAND.z1, 0)
  return Math.max(-ISLAND.depth, (-out * ISLAND.depth) / ISLAND.skirt)
}

export class Physics {
  world!: RAPIER.World
  private ray!: RAPIER.Ray

  async init() {
    await RAPIER.init()
    this.world = new RAPIER.World({ x: 0, y: -16, z: 0 })
    this.world.timestep = STEP
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })
  }

  box(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw = 0) {
    const d = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(x, y, z)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
      .setCollisionGroups(groups(LAYER.WORLD, 0xffff))
      .setFriction(0.4)
    return this.world.createCollider(d)
  }

  /** Solid, but too thin to hide behind: lines of sight and the camera ignore it. */
  pole(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw = 0) {
    const c = this.box(x, y, z, hx, hy, hz, yaw)
    c.setCollisionGroups(groups(LAYER.PROP, 0xffff))
    return c
  }

  cast(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    max: number,
    mask: number,
    exclude?: RAPIER.RigidBody,
  ) {
    const r = this.ray
    r.origin.x = ox
    r.origin.y = oy
    r.origin.z = oz
    r.dir.x = dx
    r.dir.y = dy
    r.dir.z = dz
    return this.world.castRay(r, max, true, undefined, queryMask(mask), undefined, exclude)
  }

  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const dx = bx - ax,
      dy = by - ay,
      dz = bz - az
    const len = Math.hypot(dx, dy, dz)
    if (len < 0.01) return true
    return !this.cast(ax, ay, az, dx / len, dy / len, dz / len, len, LAYER.WORLD)
  }
}
