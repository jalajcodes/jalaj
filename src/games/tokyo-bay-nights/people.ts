import * as THREE from 'three/webgpu'
import { BLOCKS, HALF, PITCH, STEP, blockAt, clamp, damp, dist2, groundY, pick, rand, wrapAngle } from './core'
import type { Game } from './game'
import { COP_LOOK, CREW_LOOK, Human, randomLook } from './humans'

const RING = 28.6
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
]

/** Knock-down, get-up and walk-cycle state shared by everyone on foot. */
export function animate(h: Human, dt: number) {
  const flat = Math.hypot(h.vel.x, h.vel.z)
  h.gait = damp(h.gait, h.downFor > 0 || h.dead ? 0 : flat, 12, dt)
  h.phase += h.gait * dt * (h.gait > 4 ? 1.75 : 2.5)
  h.tilt = damp(h.tilt, h.downFor > 0 || h.dead ? 1 : 0, 8, dt)
  h.punch = Math.max(0, h.punch - dt * 3)
}

export function tumble(h: Human, dt: number) {
  h.vel.y -= 18 * dt
  h.pos.addScaledVector(h.vel, dt)
  const y = groundY(h.pos.x, h.pos.z)
  if (h.pos.y <= y) {
    h.pos.y = y
    h.vel.multiplyScalar(Math.exp(-6 * dt))
    h.vel.y = 0
  }
  h.downFor -= dt
}

export interface Walker {
  h: Human
  bx: number
  bz: number
  corner: number
  dir: 1 | -1
  panic: number
  speed: number
  inset: number
  gone: number
}

export class Pedestrians {
  list: Walker[] = []
  target = 38
  private timer = 0

  constructor(private game: Game) {}

  seed() {
    for (let i = 0; i < this.target; i++) this.spawn(8, 110)
  }

  private spawn(near: number, far: number) {
    const p = this.game.player.pos
    const bx = clamp(Math.round((p.x + rand(-far, far) + HALF - PITCH / 2) / PITCH), 0, BLOCKS - 1)
    const bz = clamp(Math.round((p.z + rand(-far, far) + HALF - PITCH / 2) / PITCH), 0, BLOCKS - 1)
    const corner = Math.floor(Math.random() * 4)
    const w: Walker = {
      h: new Human(),
      bx,
      bz,
      corner,
      dir: Math.random() < 0.5 ? 1 : -1,
      panic: 0,
      speed: rand(1.1, 1.8),
      inset: rand(-0.9, 0.9),
      gone: 0,
    }
    const [ax, az] = this.point(w, corner)
    const [cx, cz] = this.point(w, corner - w.dir)
    const t = Math.random()
    w.h.pos.set(ax + (cx - ax) * t, groundY(ax, az), az + (cz - az) * t)
    const d = dist2(w.h.pos.x, w.h.pos.z, p.x, p.z)
    if (d < near || d > far) return
    this.push(w)
  }

  private push(w: Walker) {
    this.list.push(w)
    this.game.humans.push(w.h)
  }

  /** A driver thrown out of their car joins the nearest pavement and runs. */
  eject(x: number, z: number) {
    const bx = clamp(Math.round((x + HALF - PITCH / 2) / PITCH), 0, BLOCKS - 1)
    const bz = clamp(Math.round((z + HALF - PITCH / 2) / PITCH), 0, BLOCKS - 1)
    const lx = x - blockAt(bx)
    const lz = z - blockAt(bz)
    const corner = CORNERS.findIndex(([a, b]) => a === (Math.sign(lx) || 1) && b === (Math.sign(lz) || 1))
    const w: Walker = { h: new Human(randomLook()), bx, bz, corner, dir: 1, panic: 12, speed: 1.4, inset: 0, gone: 0 }
    w.h.pos.set(x, groundY(x, z), z)
    w.h.downFor = 0.9
    this.push(w)
    return w.h
  }

  private point(w: Walker, corner: number): [number, number] {
    const [sx, sz] = CORNERS[((corner % 4) + 4) % 4]
    const r = RING + w.inset
    return [blockAt(w.bx) + sx * r, blockAt(w.bz) + sz * r]
  }

  scare(x: number, z: number, radius: number) {
    for (const w of this.list) {
      if (w.h.dead || dist2(w.h.pos.x, w.h.pos.z, x, z) > radius) continue
      if (w.panic <= 0) {
        const [ax, az] = this.point(w, w.corner)
        if (dist2(ax, az, x, z) < dist2(w.h.pos.x, w.h.pos.z, x, z)) {
          w.dir = w.dir === 1 ? -1 : 1
          w.corner += w.dir
        }
      }
      w.panic = rand(5, 9)
    }
  }

  step() {
    const g = this.game
    const p = g.player.pos
    this.list = this.list.filter((w) => {
      const h = w.h
      if (h.dead) w.gone += STEP
      const far = dist2(h.pos.x, h.pos.z, p.x, p.z)
      if (far > 135 || w.gone > 14) {
        g.humans.splice(g.humans.indexOf(h), 1)
        return false
      }
      if (h.dead || h.downFor > 0) tumble(h, STEP)
      else {
        w.panic -= STEP
        let [x, z] = this.point(w, w.corner)
        if (dist2(x, z, h.pos.x, h.pos.z) < 0.8) {
          if (w.panic <= 0 && Math.random() < 0.3) {
            const [sx, sz] = CORNERS[((w.corner % 4) + 4) % 4]
            const alongX = Math.random() < 0.5
            const nx = w.bx + (alongX ? sx : 0)
            const nz = w.bz + (alongX ? 0 : sz)
            if (nx >= 0 && nz >= 0 && nx < BLOCKS && nz < BLOCKS) {
              w.bx = nx
              w.bz = nz
              w.corner = CORNERS.findIndex(([a, b]) => a === (alongX ? -sx : sx) && b === (alongX ? sz : -sz))
            } else w.corner += w.dir
          } else w.corner += w.dir
          ;[x, z] = this.point(w, w.corner)
        }
        const want = Math.atan2(x - h.pos.x, z - h.pos.z)
        h.yaw += clamp(wrapAngle(want - h.yaw), -7 * STEP, 7 * STEP)
        const s = w.panic > 0 ? 5.6 : w.speed
        h.vel.set(Math.sin(h.yaw) * s, 0, Math.cos(h.yaw) * s)
        h.pos.addScaledVector(h.vel, STEP)
        h.pos.y = damp(h.pos.y, groundY(h.pos.x, h.pos.z), 14, STEP)
      }
      animate(h, STEP)
      return true
    })
    if ((this.timer += STEP) > 0.2) {
      this.timer = 0
      if (this.list.length < this.target) this.spawn(50, 125)
    }
  }
}

/** An armed character on foot: a police officer or one of Shiraishi's crew. */
export class Fighter {
  h: Human
  cool = rand(0.6, 1.6)
  alert = false
  strafe = pick([-1, 1])
  gone = 0
  private side = 0

  constructor(
    private game: Game,
    x: number,
    z: number,
    public team: 'police' | 'crew',
    public accuracy = 0.5,
  ) {
    this.h = new Human(team === 'police' ? COP_LOOK : { ...CREW_LOOK, top: pick(['#d8d2c4', '#5b2f38', '#2b3f4a']) })
    this.h.pos.set(x, groundY(x, z), z)
    this.h.yaw = rand(-3, 3)
    this.h.armed = true
    this.h.health = team === 'police' ? 70 : 60
    game.humans.push(this.h)
  }

  remove() {
    const i = this.game.humans.indexOf(this.h)
    if (i >= 0) this.game.humans.splice(i, 1)
  }

  step(hostile: boolean, shoot: boolean) {
    const g = this.game
    const h = this.h
    if (h.dead || h.downFor > 0) {
      if (h.dead) this.gone += STEP
      tumble(h, STEP)
      h.pose = 'move'
      animate(h, STEP)
      return
    }
    const p = g.player.pos
    const dx = p.x - h.pos.x
    const dz = p.z - h.pos.z
    const d = Math.hypot(dx, dz)
    h.vel.set(0, 0, 0)
    h.pose = 'move'
    if (hostile) {
      const los = d < 60 && g.phys.clear(h.pos.x, h.pos.y + 1.5, h.pos.z, p.x, p.y + 1.2, p.z)
      const yaw = Math.atan2(dx, dz)
      const stop = shoot ? (los ? 13 : 1.5) : 1.4
      let move = d > stop ? yaw : d < 6 && shoot ? yaw + Math.PI : yaw + (Math.PI / 2) * this.strafe
      let speed = d > stop ? 5 : shoot ? 1.3 : 0
      if (d > stop && speed) {
        const blocked = (a: number) =>
          !!g.phys.cast(h.pos.x, h.pos.y + 0.8, h.pos.z, Math.sin(a), 0, Math.cos(a), 2.2, 1)
        if (blocked(move)) {
          this.side ||= pick([-1, 1])
          for (const a of [0.7, 1.3, 1.9])
            if (!blocked(move + a * this.side)) {
              move += a * this.side
              break
            }
        } else if (Math.random() < 0.02) this.side = 0
      } else if (g.phys.cast(h.pos.x, h.pos.y + 0.8, h.pos.z, Math.sin(move), 0, Math.cos(move), 1, 1)) {
        this.strafe *= -1
        speed = 0
      }
      h.vel.set(Math.sin(move) * speed, 0, Math.cos(move) * speed)
      h.pos.addScaledVector(h.vel, STEP)
      h.pos.y = damp(h.pos.y, groundY(h.pos.x, h.pos.z), 14, STEP)
      const face = los || speed < 2 ? yaw : move
      h.yaw += clamp(wrapAngle(face - h.yaw), -8 * STEP, 8 * STEP)
      if (shoot && los && d < 45) {
        h.pose = 'aim'
        h.aimPitch = Math.atan2(p.y - h.pos.y, d)
        if ((this.cool -= STEP) <= 0 && Math.abs(wrapAngle(yaw - h.yaw)) < 0.3) {
          this.cool = rand(0.7, 1.5)
          const from = new THREE.Vector3(
            h.pos.x + Math.sin(h.yaw) * 0.7,
            h.pos.y + 1.42,
            h.pos.z + Math.cos(h.yaw) * 0.7,
          )
          const miss = (d / 60 + g.player.vel.length() * 0.03) * (1.3 - this.accuracy)
          const at = new THREE.Vector3(
            p.x + rand(-miss, miss) * 2.2,
            p.y + 1.1 + rand(-miss, miss),
            p.z + rand(-miss, miss) * 2.2,
          )
          g.fire(from, at.sub(from).normalize(), h, 7)
        }
      }
    }
    animate(h, STEP)
  }
}
