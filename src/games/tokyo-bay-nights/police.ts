import { STEP, clamp, dist2 } from './core'
import type { Game } from './game'
import { Fighter } from './people'
import { Driver, randomLane } from './traffic'
import { SPECS, type Vehicle } from './vehicle'

interface Unit {
  d: Driver
  officer: Fighter | null
  crew: number
  lost: number
}
const UNITS = [0, 1, 3, 4, 6, 8]

export class Police {
  heat = 0
  level = 0
  seen = false
  /** Seconds left until the search is called off, while nobody can see the player. */
  cooldown = 0
  units: Unit[] = []
  arrest = 0
  lastX = 0
  lastZ = 0
  private lastSet = false
  private timer = 0

  constructor(private game: Game) {}

  crime(amount: number, floor = 0) {
    if (this.game.busy || this.game.missions.course?.street) return
    const before = this.level
    this.heat = Math.min(5.99, Math.max(this.heat + amount, floor))
    this.level = Math.floor(this.heat)
    if (before === 0 && this.level) {
      this.lastX = this.game.player.pos.x
      this.lastZ = this.game.player.pos.z
      this.lastSet = true
    }
    if (this.level > before) {
      this.cooldown = this.search() + 8
      this.game.hud.pulseHeat()
      if (before === 0) this.game.audio.radioChatter()
    }
  }
  private search = () => 8 + this.level * 3

  clear() {
    this.heat = this.level = 0
    this.arrest = 0
    for (const u of this.units) {
      u.d.mode = 'traffic'
      u.d.cruise = 11
      u.d.v.siren = false
      if (!u.officer && u.d.v.driver === 'ai') this.game.traffic.drivers.push(u.d)
      else if (u.officer) this.game.strays.push(u.officer)
    }
    this.units = []
  }

  private spawn() {
    const g = this.game
    const p = g.player.pos
    const hunting = !this.seen && this.lastSet
    const x = hunting ? this.lastX : p.x
    const z = hunting ? this.lastZ : p.z
    let s = randomLane(x, z, 85, 170)
    const inbound = () => !!s && dist2(s.x + Math.sin(s.yaw), s.z + Math.cos(s.yaw), x, z) < dist2(s.x, s.z, x, z) - 0.6
    for (let i = 0; i < 8 && !inbound(); i++) s = randomLane(x, z, 85, 170)
    if (
      !s ||
      (hunting && dist2(s.x, s.z, p.x, p.z) < 95) ||
      g.vehicles.some((v) => dist2(v.pos.x, v.pos.z, s.x, s.z) < 9)
    )
      return
    const v = g.addVehicle(SPECS.police, s.x, 0.05, s.z, s.yaw)
    v.siren = true
    const d = new Driver(v, s.from, s.to)
    d.mode = 'chase'
    this.units.push({ d, officer: null, crew: 1, lost: 0 })
  }

  step() {
    const g = this.game
    if (this.level === 0) {
      this.heat = Math.max(0, this.heat - STEP * 0.04)
      return
    }
    const pl = g.player
    const p = pl.pos
    if ((this.timer += STEP) > 1.1) {
      this.timer = 0
      if (this.units.length < UNITS[this.level]) this.spawn()
    }

    this.seen = false
    let close = false
    this.units = this.units.filter((u) => {
      const v = u.d.v
      const o = u.officer
      const eye = o && !o.h.dead ? o.h.pos : v.pos
      const d = dist2(eye.x, eye.z, p.x, p.z)
      const alive = o ? !o.h.dead : !v.wrecked && !v.sunk && v.driver === 'ai'
      const los = alive && d < 80 && g.phys.clear(eye.x, eye.y + 1.6, eye.z, p.x, p.y + 1.3, p.z)
      if (los) {
        this.seen = true
        this.lastX = p.x
        this.lastZ = p.z
        this.lastSet = true
      }
      if (!alive || d > 260) {
        if (!alive) u.lost += STEP
        if (d > 260 || u.lost > 3) {
          v.siren = false
          if (v.driver === 'ai') v.driver = 'none'
          if (o) g.strays.push(o)
          return false
        }
        if (o) o.step(false, false)
        return true
      }

      u.d.tx = this.lastX
      u.d.tz = this.lastZ
      if (o) {
        const back = dist2(o.h.pos.x, o.h.pos.z, v.pos.x, v.pos.z)
        o.step(true, this.level > 1)
        if (!pl.car && d < 2.2 && Math.abs(o.h.pos.y - p.y) < 3 && this.level === 1) close = true
        if (pl.car && Math.abs(pl.car.speed) > 6 && d > 16 && back < 25 && !v.wrecked && v.driver === 'none') {
          o.remove()
          u.officer = null
          v.driver = 'ai'
          v.siren = true
        }
        return true
      }

      const slow = pl.car ? Math.abs(pl.car.speed) < 3 : true
      if (los && slow && d < (pl.car ? 9 : 15)) {
        v.throttle = v.speed > 0.6 ? -1 : 0
        v.handbrake = true
        if (Math.abs(v.speed) < 1.2) {
          v.driver = 'none'
          v.handbrake = false
          v.openDoor(-1, 0.8)
          u.officer = new Fighter(
            g,
            v.pos.x - v.left.x * 1.7,
            v.pos.z - v.left.z * 1.7,
            'police',
            0.35 + this.level * 0.12,
          )
        }
      } else if (los && d < 48) {
        const lead = pl.car ? 0.35 : 0
        u.d.chase(p.x + pl.vel.x * lead, p.z + pl.vel.z * lead, clamp(d * 0.9 + pl.vel.length(), 7, v.spec.top))
      } else u.d.roads(g)
      if (pl.car && d < 4 && Math.abs(v.pos.y - p.y) < 3 && Math.abs(pl.car.speed) < 1.5) close = true
      return true
    })

    if (this.seen) this.cooldown = Math.max(this.cooldown, this.search())
    else if ((this.cooldown -= STEP) <= 0) {
      this.clear()
      g.hud.toast('You lost them', 'The police have called off the search.')
      return
    }
    this.arrest = close ? this.arrest + STEP : Math.max(0, this.arrest - STEP * 2)
    if (this.arrest > 1.6) g.down('booked')
  }

  removeCar(v: Vehicle) {
    this.units = this.units.filter((u) => u.d.v !== v)
  }
}
