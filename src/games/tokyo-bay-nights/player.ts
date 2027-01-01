import * as THREE from 'three/webgpu'
import { LAYER, RAPIER, STEP, WATER_Y, clamp, damp, groundY, groups, lerp, queryMask, seabedY, wrapAngle } from './core'
import type { Game } from './game'
import { Human, MIKA } from './humans'
import type { Frame } from './input'
import { tumble } from './people'
import { TRACK_Z, type Rail } from './rail'
import { SEATS } from './bikebody'
import { Boats } from './boats'
import { geometry, openTop, seatOf, type Vehicle } from './vehicle'

export const WEAPONS = [
  { name: 'Fists', damage: 22, rate: 0.42, spread: 0, auto: false },
  { name: 'Sidearm', damage: 30, rate: 0.24, spread: 0.008, auto: false },
  { name: 'Compact SMG', damage: 17, rate: 0.085, spread: 0.026, auto: true },
]
const HALF_H = 0.55
const R = 0.32

const chest = (h: Human, out: THREE.Vector3) => out.copy(h.pos).setY(h.pos.y + (h.downFor > 0 ? 0.35 : 1.2))

/** Getting into or out of a vehicle. `at` is relative to it, so this works even if it is still rolling. */
interface Move {
  v: Vehicle
  side: number
  at: THREE.Vector3
  t: number
  age: number
  stage: 'walk' | 'open' | 'in' | 'out'
  yaw: number
}

export class Player {
  human = new Human(MIKA)
  pos = new THREE.Vector3(-190, 0.2, 224)
  prev = this.pos.clone()
  vel = new THREE.Vector3()
  car: Vehicle | null = null
  riding: Rail | null = null
  health = 100
  armor = 0
  money = 150
  weapon = 0
  ammo = [Infinity, 36, 0]
  swimming = false
  camYaw = Math.PI
  camPitch = 0.16
  aiming = false
  private body: RAPIER.RigidBody
  private collider: RAPIER.Collider
  private ctl: RAPIER.KinematicCharacterController
  private vy = 0
  private onGround = false
  private cool = 0
  private lookIdle = 9
  private hurtAt = 9
  private triggerWas = false
  private camDist = 5
  shake = 0
  /** The car underfoot, if she is standing on one. */
  perch: Vehicle | null = null
  private carry = new THREE.Vector3()
  assist = true
  target: Human | null = null
  private snap = 0
  private aimWas = false
  private eyeY = 0

  /** Under way while getting in or out, when the controls wait. */
  move: Move | null = null
  private lastAt = new THREE.Vector3()
  private ease = new THREE.Vector3()
  private wasCar = false

  constructor(private game: Game) {
    const w = game.phys.world
    this.body = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
    this.collider = w.createCollider(
      RAPIER.ColliderDesc.capsule(HALF_H, R).setCollisionGroups(groups(LAYER.PLAYER, 0)),
      this.body,
    )
    this.ctl = w.createCharacterController(0.02)
    this.ctl.enableAutostep(0.4, 0.15, true)
    this.ctl.enableSnapToGround(0.3)
    this.ctl.setMaxSlopeClimbAngle(0.95)
    game.humans.push(this.human)
    this.place(this.pos.x, this.pos.z)
  }

  /** Walks to the nearer side of a vehicle, gets in or on, and then takes the controls. */
  climb(v: Vehicle) {
    v.driver = 'none'
    v.throttle = v.steer = 0
    const at = v.local(this.pos, new THREE.Vector3())
    this.perch = this.target = null
    this.carry.set(0, 0, 0)
    this.move = { v, side: at.x < 0 ? -1 : 1, at: at.setY(0), t: 0, age: 0, stage: 'walk', yaw: 0 }
  }

  /** Gets out at walking pace with the door, or jumps if it is moving. */
  leave() {
    const v = this.car
    if (!v) return
    if (v.spec.boat || v.vel.length() > 3.5 || v.grounded < 2 || v.sunk || v.up.y < 0.7) return this.exit()
    this.release(v)
    const side = this.clearSide(v)
    const s = seatOf(v.spec)
    const at = new THREE.Vector3(v.spec.bike ? 0 : side * 0.36, 0, v.spec.bike ? 0 : this.doorway(v) + 0.35)
    if (!v.spec.bike) this.human.seat = s
    this.human.sit = 1
    this.human.hidden = false
    this.move = { v, side, at, t: 0, age: 0, stage: 'out', yaw: 0 }
    if (!v.spec.bike) {
      v.openDoor(side, 0.85)
      this.game.audio.door(v.pos, true)
    }
    this.transfer({ x: 0, y: 0 } as Frame)
  }

  private doorway = (v: Vehicle) => geometry(v.spec).doors?.rear ?? 0

  /** Stops a change of place part way, leaving the player standing beside the vehicle. */
  halt() {
    const m = this.move
    if (!m) return
    this.move = null
    const h = this.human
    h.sit = h.grab = 0
    h.seat = h.mount = null
    h.helmet = false
    if (m.stage !== 'walk') this.beside(m.v, m.side)
  }

  private transfer(f: Frame) {
    const m = this.move!
    const { v, side } = m
    const h = this.human
    const s = v.spec
    const out = m.stage === 'out'
    m.t += STEP
    m.age += STEP
    if (h.downFor > 0 || h.dead || this.game.busy || v.wrecked || v.sunk || v.up.y < 0.6) return this.halt()

    const edge = s.W / 2 + (s.bike ? 0.34 : 0.5)
    const rear = this.doorway(v)
    const door = new THREE.Vector3(side * edge, 0, s.bike ? SEATS[s.bike].hip[1] + 0.1 : rear - 0.04)
    const seat = new THREE.Vector3(s.bike ? 0 : side * 0.36, 0, s.bike ? 0 : rear + 0.35)
    const facing = (x: number, z: number) => Math.atan2(v.left.x * x + v.fwd.x * z, v.left.z * x + v.fwd.z * z)
    const turn = (to: number, rate: number) => (h.yaw += wrapAngle(to - h.yaw) * (1 - Math.exp(-rate * STEP)))
    const before = this.pos.clone()
    let lift = 0

    if (m.stage === 'walk') {
      if (m.age > 0.3 && Math.hypot(f.x, f.y) > 0.6) return this.halt()
      // Round the corner of the car first, rather than through it.
      const round = Math.abs(m.at.x) < edge - 0.05 && Math.abs(m.at.z - door.z) > 0.3
      const to = round ? new THREE.Vector3(side * edge, 0, m.at.z) : door
      const way = to.clone().sub(m.at)
      const left = way.length()
      const step = Math.min(left, 4.4 * STEP)
      if (left > 0.001) m.at.addScaledVector(way.normalize(), step)
      turn(left > 0.15 ? facing(way.x, way.z) : facing(-side, 0), 12)
      if (!round && left < 0.06) {
        m.stage = 'open'
        m.t = 0
      } else if (m.age > 3) return this.halt()
    } else if (m.stage === 'open') {
      turn(facing(-side, 0), 16)
      if (s.bike || m.t > 0.42) {
        m.stage = 'in'
        m.t = 0
        m.yaw = wrapAngle(h.yaw - v.yaw)
        h.seat = seatOf(s)
        this.game.claim(v, side)
      } else if (m.t - STEP < 0.14 && m.t >= 0.14) {
        v.openDoor(side, 1.05)
        this.game.audio.door(v.pos, true)
      }
      h.handle.set(side * 0.1, geometry(s).doors?.handle ?? 0.8, 0.42)
      h.grab = s.bike ? 0 : Math.sin(Math.PI * clamp(m.t / 0.42, 0, 1))
    } else {
      const time = s.bike ? 0.5 : 0.6
      const wait = out && !s.bike ? 0.2 : 0
      const u = clamp((m.t - wait) / time, 0, 1)
      const k = out ? 1 - u : u
      const e = k * k * (3 - 2 * k)
      h.grab = 0
      m.at.lerpVectors(door, seat, e)
      h.sit = clamp(k * 1.25 - 0.12, 0, 1)
      if (s.bike) lift = Math.sin(Math.PI * e) * 0.16
      if (out) m.yaw = (1 - e) * side * (s.bike ? 0.5 : 1.1)
      h.yaw = v.yaw + m.yaw * (out ? 1 : 1 - clamp(k * 1.6, 0, 1))
      if (u >= 1) {
        if (!out) return this.enter(v)
        this.move = null
        h.sit = 0
        h.seat = null
        this.beside(v, side, true)
        h.advance(STEP)
        return
      }
    }
    const inside = m.stage === 'walk' || m.stage === 'open' ? 0 : h.sit
    this.pos.copy(m.at).applyQuaternion(v.quat).add(v.pos)
    const floor = Math.max(v.pos.y, groundY(this.pos.x, this.pos.z))
    this.pos.y = lerp(floor, v.pos.y, inside) + lift
    this.vel.copy(this.pos).sub(before).divideScalar(STEP).setY(0)
    if (m.stage !== 'walk') this.vel.multiplyScalar(0.3)
    this.sync()
    h.pos.copy(this.pos)
    h.vel.copy(this.vel)
    h.pose = 'move'
    h.armed = false
    h.airborne = false
    h.advance(STEP)
  }

  place(x: number, z: number, yaw = this.human.yaw, y = groundY(x, z)) {
    this.pos.set(x, y + 0.05, z)
    this.prev.copy(this.pos)
    this.vel.set(0, 0, 0)
    this.vy = 0
    this.perch = null
    this.carry.set(0, 0, 0)
    this.human.yaw = yaw
    this.human.downFor = 0
    this.human.tilt = 0
    this.human.dead = false
    this.sync()
  }
  private sync() {
    this.body.setTranslation({ x: this.pos.x, y: this.pos.y + HALF_H + R, z: this.pos.z }, true)
  }

  hurt(n: number) {
    if (this.game.busy || this.game.cheats.safe) return
    this.hurtAt = 0
    const soak = Math.min(this.armor, n * 0.7)
    this.armor -= soak
    this.health -= n - soak
    this.game.hud.hurt()
    if (this.health <= 0) this.game.down('hurt')
  }

  enter(v: Vehicle) {
    this.perch = this.target = null
    this.eyeY = 0
    this.car = v
    v.driver = 'player'
    v.siren = false
    this.move = null
    this.human.sit = this.human.grab = 0
    this.human.seat = null
    this.swimming = false
    this.human.hidden = !openTop(v.spec)
    if (openTop(v.spec)) v.carry(this.human, true)
    this.lookIdle = 9
  }

  private release(v: Vehicle) {
    if (openTop(v.spec)) v.carry(this.human, false)
    if (v.spec.bike) this.human.seat = seatOf(v.spec)
    v.driver = 'none'
    v.throttle = v.steer = 0
    v.handbrake = false
    this.car = null
  }

  private clearSide(v: Vehicle) {
    const d = v.spec.W / 2 + 1.3
    const free = (s: number) =>
      !this.game.phys.cast(v.pos.x, v.pos.y + 0.9, v.pos.z, v.left.x * s, 0, v.left.z * s, d, LAYER.WORLD)
    return free(-1) || !free(1) ? -1 : 1
  }

  private beside(v: Vehicle, side: number, turned = false) {
    const d = v.spec.W / 2 + (v.spec.bike ? 0.5 : 0.7)
    const along = turned && !v.spec.bike ? this.doorway(v) - 0.04 : 0
    this.pos.set(
      v.pos.x + v.left.x * side * d + v.fwd.x * along,
      Math.max(v.pos.y, groundY(v.pos.x, v.pos.z)) + 0.15,
      v.pos.z + v.left.z * side * d + v.fwd.z * along,
    )
    this.prev.copy(this.pos)
    this.vel.copy(v.vel)
    if (!turned) this.human.yaw = v.yaw
    this.vy = 0
    this.sync()
  }

  /** Out at once: a jump from a moving car, or a start somewhere else. */
  exit() {
    const v = this.car
    if (!v) return
    this.release(v)
    this.human.seat = null
    this.human.sit = 0
    this.human.hidden = false
    if (v.spec.boat) {
      const dry = Boats.ashore(this.game.phys, v)
      if (dry) return this.place(dry.x, dry.z, v.yaw, dry.y)
      this.beside(v, this.clearSide(v))
      return
    }
    this.beside(v, this.clearSide(v))
    if (v.vel.length() > 9) {
      this.human.downFor = 1.1
      this.hurt(v.vel.length() * 0.9)
    }
  }

  /** Comes off a bike that has hit something. */
  thrown(hard: number) {
    const v = this.car
    if (!v) return
    const way = v.lastVel.clone()
    this.exit()
    v.fallen = true
    this.pos.copy(v.pos).y += 0.9
    this.prev.copy(this.pos)
    this.sync()
    this.vel.copy(way.multiplyScalar(0.55)).setY(3.5 + hard * 0.12)
    this.human.downFor = 1.5
    this.hurt(Math.min(55, hard * 1.4))
  }

  board(r: Rail) {
    this.riding = r
    this.human.hidden = true
  }
  alight() {
    const r = this.riding
    if (!r) return
    this.riding = null
    this.human.hidden = false
    this.place(r.x, TRACK_Z + 3.6, 0, 1.1)
  }

  look(f: Frame, dt: number) {
    if (Math.abs(f.dx) + Math.abs(f.dy) > 0.0005) this.lookIdle = 0
    else this.lookIdle += dt
    this.camYaw = wrapAngle(this.camYaw - f.dx)
    this.camPitch = clamp(this.camPitch + f.dy, -0.55, 1.2)
    const v = this.car
    if (v && this.lookIdle > 1.1 && Math.abs(v.speed) > 2) {
      // The drawn heading moves between physics steps, so following it keeps the camera from stuttering.
      const q = v.group.quaternion
      const yaw = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y))
      const want = v.speed > -1 ? yaw : yaw + Math.PI
      this.camYaw = wrapAngle(this.camYaw + wrapAngle(want - this.camYaw) * (1 - Math.exp(-3.4 * dt)))
      this.camPitch = damp(this.camPitch, 0.17, 2.5, dt)
    }
  }

  step(f: Frame) {
    const dt = STEP
    this.prev.copy(this.pos)
    this.cool -= dt
    this.hurtAt += dt
    this.shake *= Math.exp(-dt * 6)
    if (this.hurtAt > 6 && this.health < 50 && this.health > 0) this.health += dt * 4
    const h = this.human
    const v = this.car
    if (this.riding) {
      this.pos.set(this.riding.x, 2.4, TRACK_Z)
      this.vel.set(0, 0, 0)
      this.sync()
      return
    }
    if (this.move) return this.transfer(f)
    if (v) {
      v.throttle = f.y
      v.steer = -f.x
      v.handbrake = f.brake
      this.pos.copy(v.pos)
      this.vel.copy(v.vel)
      this.aiming = false
      this.sync()
      if (openTop(v.spec)) {
        h.vel.set(0, 0, 0)
        h.advance(dt)
      }
      if (v.sunk && v.pos.y < WATER_Y - 0.5) this.exit()
      return
    }
    const deep = this.floor() < WATER_Y - 0.9
    this.swimming = deep && this.pos.y < WATER_Y - 0.55
    h.armed = this.weapon > 0 && !this.swimming
    this.aiming = f.aim && this.weapon > 0 && !this.swimming && h.downFor <= 0

    this.ride()
    if (h.downFor > 0 || h.dead) {
      this.target = null
      h.pos.copy(this.pos)
      h.vel.copy(this.vel)
      tumble(h, dt)
      const move = { x: h.pos.x - this.pos.x, y: h.pos.y - this.pos.y, z: h.pos.z - this.pos.z }
      this.shift(move)
      this.vel.copy(h.vel)
      h.pos.copy(this.pos)
      h.pose = 'move'
      h.advance(dt)
      return
    }

    const len = Math.min(1, Math.hypot(f.x, f.y))
    const max = this.swimming ? 2.6 : this.aiming ? 2.2 : f.sprint ? 8.2 : 4.6
    const sin = Math.sin(this.camYaw),
      cos = Math.cos(this.camYaw)
    const wx = (sin * f.y - cos * f.x) * max
    const wz = (cos * f.y + sin * f.x) * max
    const rate = this.onGround || this.swimming ? 11 : 2.5
    this.vel.x = damp(this.vel.x, wx, rate, dt)
    this.vel.z = damp(this.vel.z, wz, rate, dt)
    if (this.aiming || (f.fire && this.weapon > 0)) h.yaw += wrapAngle(this.camYaw - h.yaw) * (1 - Math.exp(-20 * dt))
    else if (len > 0.1) h.yaw += wrapAngle(Math.atan2(wx, wz) - h.yaw) * (1 - Math.exp(-13 * dt))

    if (this.swimming) this.vy = damp(this.vy, (WATER_Y - 1.05 - this.pos.y) * 4, 6, dt)
    else {
      if (this.onGround && this.vy < 0) this.vy = -1
      if (f.jump && this.onGround) {
        this.vy = 7
        this.onGround = false
      }
      this.vy -= 17 * this.game.cheats.pull * dt
    }
    const fall = this.vy
    const c = this.carry
    this.shift({ x: (this.vel.x + c.x) * dt, y: (this.vy + c.y) * dt, z: (this.vel.z + c.z) * dt })
    if (this.onGround && fall < -13) {
      this.hurt((-fall - 12) * 6)
      h.downFor = 0.8
    }
    if (this.onGround) this.vy = Math.max(this.vy, -1)
    if (Math.abs(this.pos.x) > 640 || Math.abs(this.pos.z) > 640) {
      this.pos.x = clamp(this.pos.x, -640, 640)
      this.pos.z = clamp(this.pos.z, -640, 640)
      this.sync()
    }

    h.pos.copy(this.pos)
    h.vel.copy(this.vel)
    const turn = wrapAngle(this.camYaw - h.yaw)
    h.pose = this.swimming ? 'swim' : this.aiming || (h.armed && f.fire) ? 'aim' : 'move'
    h.aimPitch = -this.camPitch + 0.1
    if (this.swimming) h.phase += dt * 3
    h.airborne = !this.onGround && !this.swimming && this.pos.y - this.floor() > 0.12
    h.gaze = Math.abs(turn) < 1.9 ? clamp(turn, -1, 1) || 0.001 : 0.001
    h.advance(dt)
    this.seek(f)
    this.shoot(f)
  }

  /** Finds the car underfoot and picks up its motion, so standing on a moving roof works. */
  private ride() {
    const p = this.pos
    let on: Vehicle | null = null
    if (this.vy <= 0.5 && this.human.downFor <= 0) {
      const hit = this.game.phys.cast(
        p.x,
        p.y + 0.6,
        p.z,
        0,
        -1,
        0,
        0.6 + (this.perch ? 0.45 : 0.15),
        LAYER.WORLD | LAYER.CAR,
      )
      const body = hit?.collider.parent()
      on = (body && this.game.vehicles.find((v) => v.body.handle === body.handle)) || null
    }
    if (on) {
      if (!this.perch) this.vel.sub(on.vel).setY(0)
      const rx = p.x - on.pos.x
      const ry = p.y - on.pos.y
      const rz = p.z - on.pos.z
      const a = on.ang
      this.carry.set(on.vel.x + a.y * rz - a.z * ry, on.vel.y + a.z * rx - a.x * rz, on.vel.z + a.x * ry - a.y * rx)
      this.human.yaw += a.y * STEP
    } else if (this.perch) {
      this.vel.add(this.carry).setY(0)
      this.vy += this.carry.y
      this.carry.set(0, 0, 0)
    }
    this.perch = on
  }

  /** Picks the person nearest the crosshair and eases the view onto them. */
  private seek(f: Frame) {
    const pressed = this.aiming && !this.aimWas
    this.aimWas = this.aiming
    this.snap = pressed ? 0.3 : Math.max(0, this.snap - STEP)
    if (!this.assist || this.weapon === 0 || this.swimming || !this.ammo[this.weapon]) {
      this.target = null
      return
    }
    const o = new THREE.Vector3()
    const d = new THREE.Vector3()
    const to = new THREE.Vector3()
    this.aimRay(o, d)
    let best = 1
    let found: Human | null = null
    for (const h of this.game.humans) {
      if (h === this.human || h.hidden || h.dead) continue
      const far = Math.hypot(h.pos.x - this.pos.x, h.pos.z - this.pos.z)
      if (far > (h.armed ? 55 : 28)) continue
      chest(h, to).sub(o)
      // Armed people are what you usually want, so passers-by only count when the crosshair is right on them.
      const cone = (h.armed ? (this.snap > 0 ? 0.45 : this.aiming ? 0.17 : 0.12) : 0.05) * (h === this.target ? 1.5 : 1)
      const score = to.normalize().angleTo(d) / cone + (far / 60) * 0.2
      if (score >= best) continue
      const c = chest(h, to)
      if (!this.game.phys.clear(this.pos.x, this.pos.y + 1.44, this.pos.z, c.x, c.y, c.z)) continue
      best = score
      found = h
    }
    this.target = found
    if (!found || !(this.aiming || f.fire)) return
    chest(found, to).sub(o).normalize()
    const rate = this.snap > 0 ? 15 : 6 / (1 + (Math.abs(f.dx) + Math.abs(f.dy)) * 80)
    const k = 1 - Math.exp(-rate * STEP)
    this.camYaw = wrapAngle(this.camYaw + wrapAngle(Math.atan2(to.x, to.z) - this.camYaw) * k)
    this.camPitch += (-Math.asin(clamp(to.y, -1, 1)) - this.camPitch) * k
  }

  private floor() {
    return this.pos.y > -0.6 ? groundY(this.pos.x, this.pos.z) : seabedY(this.pos.x, this.pos.z)
  }

  private shift(d: { x: number; y: number; z: number }) {
    this.ctl.computeColliderMovement(this.collider, d, undefined, queryMask(LAYER.WORLD | LAYER.CAR | LAYER.PROP))
    const m = this.ctl.computedMovement()
    this.onGround = this.ctl.computedGrounded()
    this.pos.x += m.x
    this.pos.y += m.y
    this.pos.z += m.z
    const floor = this.floor()
    if (this.pos.y < floor) {
      this.pos.y = floor
      this.onGround = true
    }
    this.sync()
  }

  aimRay(origin: THREE.Vector3, dir: THREE.Vector3) {
    const cp = Math.cos(this.camPitch)
    dir.set(Math.sin(this.camYaw) * cp, -Math.sin(this.camPitch), Math.cos(this.camYaw) * cp)
    origin.copy(this.game.camera.position)
  }

  private shoot(f: Frame) {
    const w = WEAPONS[this.weapon]
    const pulled = f.fire && (w.auto || !this.triggerWas)
    this.triggerWas = f.fire
    if (!pulled || this.cool > 0 || this.swimming) return
    this.cool = w.rate
    const g = this.game
    const h = this.human
    if (this.weapon === 0) {
      h.punch = 1
      const x = this.pos.x + Math.sin(h.yaw) * 0.9
      const z = this.pos.z + Math.cos(h.yaw) * 0.9
      for (const o of g.humans) {
        if (o === h || o.dead || Math.hypot(o.pos.x - x, o.pos.z - z) > 0.95) continue
        g.audio.thud(o.pos)
        g.damageHuman(o, w.damage, true)
        o.punched(h.yaw)
        break
      }
      return
    }
    if (this.ammo[this.weapon] <= 0) {
      g.audio.tick()
      this.weapon = 0
      return
    }
    this.ammo[this.weapon]--
    const o = new THREE.Vector3()
    const d = new THREE.Vector3()
    this.aimRay(o, d)
    const spread = w.spread * (this.aiming ? 1 : 2.4)
    d.x += (Math.random() - 0.5) * spread
    d.y += (Math.random() - 0.5) * spread
    d.z += (Math.random() - 0.5) * spread
    d.normalize()
    const lead = Math.max(0, o.distanceTo(this.pos) - 0.6)
    const target = this.target
      ? chest(this.target, new THREE.Vector3())
      : g.probe(o.clone().addScaledVector(d, lead), d, h).point
    const muzzle = new THREE.Vector3(
      this.pos.x + Math.sin(h.yaw) * 0.75 - Math.cos(h.yaw) * 0.2,
      this.pos.y + 1.44,
      this.pos.z + Math.cos(h.yaw) * 0.75 + Math.sin(h.yaw) * 0.2,
    )
    g.fire(muzzle, target.sub(muzzle).normalize(), h, w.damage)
    this.camPitch -= this.weapon === 2 ? 0.006 : 0.014
    this.shake = Math.max(this.shake, 0.05)
  }

  camera(cam: THREE.PerspectiveCamera, alpha: number, dt: number) {
    const v = this.car
    const at = new THREE.Vector3()
    if (v) at.lerpVectors(v.prevPos, v.pos, alpha)
    else at.lerpVectors(this.prev, this.pos, alpha)
    const riding = !!v
    if (riding !== this.wasCar) {
      this.wasCar = riding
      this.ease.copy(this.lastAt).sub(at)
      if (this.ease.length() > 5) this.ease.set(0, 0, 0)
    }
    this.lastAt.copy(at)
    this.human.pos.copy(at)
    this.human.prev.copy(at)
    this.human.prevYaw = this.human.yaw
    at.addScaledVector(this.ease, 1)
    this.ease.multiplyScalar(Math.exp(-5 * dt))
    if (v) {
      // The body bobs on its springs; the view should not.
      this.eyeY = this.eyeY && Math.abs(at.y - this.eyeY) < 2 ? damp(this.eyeY, at.y, 9, dt) : at.y
      at.y = this.eyeY
    }
    const fast = v ? clamp(Math.abs(v.speed) / 50, 0, 1) : 0
    const want = this.riding
      ? 17
      : v
        ? (v.spec.bike ? 4.1 : v.spec.L * 0.75 + 3.1) + fast * 1.6
        : this.aiming
          ? 2.1
          : 4.6
    const cp = Math.cos(this.camPitch)
    const d = new THREE.Vector3(Math.sin(this.camYaw) * cp, -Math.sin(this.camPitch), Math.cos(this.camYaw) * cp)
    at.y += v ? 1.55 : this.swimming ? 1.5 : 1.62
    if (!v && !this.riding) {
      const s = this.aiming ? 0.62 : 0.3
      at.x -= Math.cos(this.camYaw) * s
      at.z += Math.sin(this.camYaw) * s
    }
    this.camDist = damp(this.camDist, want, 8, dt)
    const hit = this.riding
      ? null
      : this.game.phys.cast(at.x, at.y, at.z, -d.x, -d.y, -d.z, this.camDist + 0.3, LAYER.WORLD)
    const dist = hit ? Math.max(0.6, hit.timeOfImpact - 0.3) : this.camDist
    if (hit) this.camDist = Math.min(this.camDist, dist + 0.5)
    // Inside a low car the top of a seated head would show through the roof.
    const inside = this.move && !this.move.v.spec.bike && this.human.sit > 0.8
    if (!v || openTop(v.spec)) this.human.hidden = !!this.riding || dist < 1 || !!inside
    cam.position.copy(at).addScaledVector(d, -dist)
    cam.position.y = Math.max(cam.position.y, WATER_Y + 0.5)
    const s = this.shake
    cam.position.x += (Math.random() - 0.5) * s
    cam.position.y += (Math.random() - 0.5) * s
    cam.lookAt(cam.position.x + d.x, cam.position.y + d.y, cam.position.z + d.z)
    cam.fov = damp(cam.fov, (this.aiming ? 48 : 62 + fast * 16) + (cam.aspect < 1 ? 14 : 0), 7, dt)
    cam.updateProjectionMatrix()
  }
}
