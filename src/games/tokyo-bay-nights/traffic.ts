import { BLOCKS, HALF, LANE, LAYER, PITCH, STEP, clamp, dist2, nodeAt, pick, rand, wrapAngle } from './core'
import type { Game } from './game'
import { TRACK_Z } from './rail'
import { SPECS, TRAFFIC_MIX, type Vehicle } from './vehicle'

type Node = [number, number]
const DIRS: Node[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
]
const inside = (n: Node) => n[0] >= 0 && n[1] >= 0 && n[0] <= BLOCKS && n[1] <= BLOCKS

/** End points of the left-hand lane between two neighbouring junctions. */
function lane(a: Node, b: Node) {
  const dx = Math.sign(b[0] - a[0])
  const dz = Math.sign(b[1] - a[1])
  const lx = dz * LANE
  const lz = -dx * LANE
  return {
    dx,
    dz,
    x0: nodeAt(a[0]) + dx * 9 + lx,
    z0: nodeAt(a[1]) + dz * 9 + lz,
    x1: nodeAt(b[0]) - dx * 12 + lx,
    z1: nodeAt(b[1]) - dz * 12 + lz,
    len: PITCH - 21,
  }
}

export class Driver {
  from: Node
  to: Node
  next: Node
  stuck = 0
  reverse = 0
  mode: 'traffic' | 'chase' | 'flee' = 'traffic'
  honk = 0
  cruise = rand(9.5, 12.5)
  tx = 0
  tz = 0

  constructor(
    public v: Vehicle,
    from: Node,
    to: Node,
  ) {
    this.from = from
    this.to = to
    this.next = this.choose()
    v.driver = 'ai'
  }

  private choose(): Node {
    const back = (n: Node) => n[0] === this.from[0] && n[1] === this.from[1]
    const opts = DIRS.map(([x, z]) => [this.to[0] + x, this.to[1] + z] as Node).filter((n) => inside(n) && !back(n))
    if (this.mode === 'traffic') return pick(opts)
    const sign = this.mode === 'flee' ? -1 : 1
    const score = (n: Node) => sign * dist2(nodeAt(n[0]), nodeAt(n[1]), this.tx, this.tz)
    return opts.reduce((a, b) => (score(b) < score(a) ? b : a))
  }

  /** Steers towards a point and sets the throttle for the wanted speed, backing up when jammed. */
  private drive(x: number, z: number, want: number) {
    const v = this.v
    const d = wrapAngle(Math.atan2(x - v.pos.x, z - v.pos.z) - v.yaw)
    if (this.reverse > 0) {
      this.reverse -= STEP
      v.steer = clamp(-d * 2, -1, 1)
      v.throttle = -0.8
      return
    }
    v.steer = clamp(d * 2.1, -1, 1)
    if (Math.abs(d) > 1.2) want = Math.min(want, 6)
    v.throttle = want < 0.3 ? (v.speed > 0.4 ? -1 : 0) : clamp((want - v.speed) * 0.45, -1, 1)
    v.handbrake = want < 0.3 && Math.abs(v.speed) < 1
    if (want > 2 && Math.abs(v.speed) < 0.8) {
      this.stuck += STEP
      if (this.stuck > 1.8) {
        this.stuck = 0
        this.reverse = 1.3
      }
    } else this.stuck = Math.max(0, this.stuck - STEP)
  }

  chase(x: number, z: number, speed: number) {
    this.drive(x, z, speed)
  }

  roads(game: Game) {
    const v = this.v
    let L = lane(this.from, this.to)
    let t = (v.pos.x - L.x0) * L.dx + (v.pos.z - L.z0) * L.dz
    const lawful = this.mode === 'traffic'
    if (t >= L.len) {
      const axis = L.dx ? 0 : 1
      const go = !lawful || game.city.signal(this.to[0], this.to[1], axis) === 0 || t > L.len + 3.5
      if (go) {
        this.from = this.to
        this.to = this.next
        this.next = this.choose()
        L = lane(this.from, this.to)
        t = (v.pos.x - L.x0) * L.dx + (v.pos.z - L.z0) * L.dz
      }
    }
    const look = 5 + Math.abs(v.speed) * 0.45
    const entry = Math.hypot(v.pos.x - L.x0, v.pos.z - L.z0)
    const at = t < 0 ? Math.max(0, look - entry) : t + look
    const x = L.x0 + L.dx * at
    const z = L.z0 + L.dz * at

    let want = lawful ? this.cruise : v.spec.top * 0.62
    const turning = this.next[0] - this.to[0] !== L.dx || this.next[1] - this.to[1] !== L.dz
    const left = L.len - t
    if (turning && left < 22) want = Math.min(want, lawful ? 6 : 10)
    if (t < 1) want = Math.min(want, lawful ? 6.5 : 11)
    if (lawful) {
      const s = game.city.signal(this.to[0], this.to[1], L.dx ? 0 : 1)
      if (s > 0 && left > -1 && left < 24) want = Math.min(want, left < 1.5 ? 0 : left * 0.55)
      want = Math.min(want, this.gap(game))
    }
    if (L.dz) want = this.railway(game, x, want, lawful)
    this.drive(x, z, want)
  }

  /** Waits at the level crossing when it is shut, or when there is no room to clear the far side. */
  private railway(game: Game, x: number, want: number, lawful: boolean) {
    const v = this.v
    const dir = v.fwd.z > 0 ? 1 : -1
    const left = (TRACK_Z - dir * 6.5 - v.pos.z) * dir - v.spec.L / 2
    if (left < -1 || left > 26) return want
    const street = nodeAt(this.to[0])
    const jammed = () =>
      game.vehicles.some((o) => {
        const past = (o.pos.z - TRACK_Z) * dir
        return o !== v && past > -3 && past < 11 && Math.abs(o.pos.x - x) < 2.2 && Math.abs(o.speed) < 1.5
      })
    const wait = lawful ? game.rail.closed(street) || jammed() : game.rail.blocking(street)
    if (wait) this.stuck = 0
    return wait ? Math.min(want, left < 1 ? 0 : left * 0.55) : want
  }

  private gap(game: Game) {
    const v = this.v
    let want = 99
    const reach = 7 + Math.max(0, v.speed) * 1.1
    const see = (px: number, pz: number, half: number, wide: number, speed: number, player: boolean) => {
      const rx = px - v.pos.x
      const rz = pz - v.pos.z
      const f = rx * v.fwd.x + rz * v.fwd.z - v.spec.L / 2 - half
      const s = rx * v.left.x + rz * v.left.z
      if (f < -half || f > reach || Math.abs(s) > wide) return
      want = Math.min(want, f < 2.2 ? 0 : Math.max(0, speed) + (f - 2.2) * 0.7)
      if (player && v.speed < 1.5) {
        this.honk += STEP
        if (this.honk > 1.6) {
          this.honk = -3
          game.audio.horn(v.pos, v.spec.mass)
        }
      }
    }
    for (const o of game.vehicles)
      if (
        o !== v &&
        Math.abs(o.pos.y - v.pos.y) < 4 &&
        Math.abs(o.pos.x - v.pos.x) < 30 &&
        Math.abs(o.pos.z - v.pos.z) < 30
      )
        see(o.pos.x, o.pos.z, o.spec.L / 2, 1.75, o.vel.x * v.fwd.x + o.vel.z * v.fwd.z, o === game.player.car)
    for (const h of game.humans)
      if (
        !h.hidden &&
        !h.dead &&
        !h.mount &&
        Math.abs(h.pos.y - v.pos.y) < 4 &&
        !(h === game.player.human && game.player.perch === v)
      )
        see(h.pos.x, h.pos.z, 0.3, 1.4, 0, h === game.player.human)
    if (want < 0.3 && this.stuck > -9) {
      this.stuck -= STEP
      if (this.stuck < -9) this.stuck = 1.7
    }
    return this.stuck > 0.5 ? 99 : want
  }
}

export function randomLane(x: number, z: number, near: number, far: number) {
  for (let i = 0; i < 24; i++) {
    const a = Math.random() * Math.PI * 2
    const r = rand(near, far)
    const n: Node = [
      clamp(Math.round((x + Math.cos(a) * r + HALF) / PITCH), 0, BLOCKS),
      clamp(Math.round((z + Math.sin(a) * r + HALF) / PITCH), 0, BLOCKS),
    ]
    const d = pick(DIRS)
    const to: Node = [n[0] + d[0], n[1] + d[1]]
    if (!inside(to)) continue
    const L = lane(n, to)
    const o = rand(4, L.len - 24)
    const px = L.x0 + L.dx * o
    const pz = L.z0 + L.dz * o
    const away = dist2(px, pz, x, z)
    if (away > near && away < far) return { from: n, to, x: px, z: pz, yaw: Math.atan2(L.dx, L.dz) }
  }
  return null
}

export class Traffic {
  drivers: Driver[] = []
  private timer = 0
  target = 28

  constructor(private game: Game) {}

  adopt(v: Vehicle, mode: Driver['mode'] = 'traffic') {
    const i = clamp(Math.round((v.pos.x + HALF) / PITCH), 0, BLOCKS)
    const j = clamp(Math.round((v.pos.z + HALF) / PITCH), 0, BLOCKS)
    const to: Node =
      Math.abs(v.fwd.x) > Math.abs(v.fwd.z) ? [i + (Math.sign(v.fwd.x) || 1), j] : [i, j + (Math.sign(v.fwd.z) || 1)]
    const ok: Node = inside(to) ? to : [i > 0 ? i - 1 : 1, j]
    const d = new Driver(v, [i, j], ok)
    d.mode = mode
    return d
  }

  seed() {
    for (let i = 0; i < this.target; i++) this.spawn(24, 190)
  }

  /** Empties the streets for a race. */
  clear() {
    for (const d of this.drivers) this.game.removeVehicle(d.v)
    this.drivers = []
  }

  private spawn(near: number, far: number) {
    const g = this.game
    const p = g.player.pos
    const s = randomLane(p.x, p.z, near, far)
    if (!s || g.vehicles.some((v) => dist2(v.pos.x, v.pos.z, s.x, s.z) < 12)) return
    const v = g.addVehicle(SPECS[pick(TRAFFIC_MIX)], s.x, 0.05, s.z, s.yaw)
    v.body.setLinvel({ x: Math.sin(s.yaw) * 8, y: 0, z: Math.cos(s.yaw) * 8 }, true)
    this.drivers.push(new Driver(v, s.from, s.to))
  }

  step() {
    const g = this.game
    const p = g.player.pos
    this.drivers = this.drivers.filter((d) => {
      if (d.v.driver !== 'ai' || d.v.wrecked || d.v.sunk) return false
      if (dist2(d.v.pos.x, d.v.pos.z, p.x, p.z) > 240) {
        g.removeVehicle(d.v)
        return false
      }
      d.roads(g)
      return true
    })
    if ((this.timer += STEP) > 0.35) {
      this.timer = 0
      if (this.drivers.length < this.target) this.spawn(125, 215)
    }
  }
}

export const canSee = (g: Game, ax: number, ay: number, az: number, bx: number, by: number, bz: number) =>
  g.phys.clear(ax, ay, az, bx, by, bz)
export const CAR_AND_WORLD = LAYER.WORLD | LAYER.CAR
