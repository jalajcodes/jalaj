import * as THREE from 'three/webgpu'
import { AudioEngine, STATIONS } from './audio'
import { City, PLACES } from './city'
import { HALF, LAYER, Physics, STEP, dist2, groundY, pick } from './core'
import { Effects } from './effects'
import { Environment } from './environment'
import type { Hud } from './hud'
import { Human, HumanRenderer } from './humans'
import type { Frame, Input } from './input'
import { Missions } from './missions'
import { Fighter, Pedestrians } from './people'
import { Player, WEAPONS } from './player'
import { Police } from './police'
import { Traffic } from './traffic'
import { SPECS, TRAFFIC_MIX, Vehicle, headMat, type Spec } from './vehicle'

const SAVE = 'tokyo-bay-nights'
interface Pickup {
  m: THREE.Mesh
  x: number
  z: number
  kind: 'cash' | 'ammo' | 'daruma'
  value: number
  life: number
}
interface Save {
  money: number
  mission: number
  found: number[]
  ammo: number[]
  jump: number
}

export class Game {
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(62, 1, 0.2, 2000)
  phys = new Physics()
  audio = new AudioEngine()
  env!: Environment
  city!: City
  fx!: Effects
  player!: Player
  traffic!: Traffic
  peds!: Pedestrians
  police!: Police
  missions!: Missions
  humans: Human[] = []
  vehicles: Vehicle[] = []
  strays: Fighter[] = []
  found: number[] = []
  bestJump = 0
  time = 0
  /** True while a fade, arrest or hospital scene is running, when nothing can hurt or chase the player. */
  busy = false
  demo = true
  private people!: HumanRenderer
  private pickups: Pickup[] = []
  private parked = new Map<number, Vehicle>()
  private byHandle = new Map<number, Vehicle>()
  private acc = 0
  private lamp = new THREE.SpotLight('#ffe9c4', 0, 60, 0.62, 0.6, 1.3)
  private air = { t: 0, x: 0, z: 0, d: 0 }
  private farePrompt = ''
  private parkTimer = 0
  private saveTimer = 0

  constructor(
    public hud: Hud,
    public input: Input,
  ) {}

  async init(progress: (p: number, label: string) => Promise<void>) {
    await progress(0.15, 'Starting the physics engine')
    await this.phys.init()
    await progress(0.35, 'Laying out the streets')
    this.env = new Environment(this.scene)
    this.city = new City(this.scene, this.phys)
    this.phys.world.step()
    await progress(0.65, 'Opening the shops')
    this.fx = new Effects(this.scene)
    this.people = new HumanRenderer(this.scene)
    this.player = new Player(this)
    this.traffic = new Traffic(this)
    this.peds = new Pedestrians(this)
    this.police = new Police(this)
    this.missions = new Missions(this)
    this.scene.add(this.lamp, this.lamp.target)
    this.load()
    this.daruma()
    const c = this.addVehicle(SPECS.coupe, -192, 0.1, 214, Math.PI * 0.5, '#d9502e')
    c.pinned = true
    this.traffic.seed()
    this.peds.seed()
    this.hud.bind(this)
    await progress(0.85, 'Turning on the neon')
  }

  private load() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE) ?? 'null') as Save | null
      if (!s) return
      this.player.money = s.money ?? 150
      this.player.ammo = [Infinity, s.ammo?.[1] ?? 36, s.ammo?.[2] ?? 0]
      this.missions.index = s.mission ?? 0
      this.found = s.found ?? []
      this.bestJump = s.jump ?? 0
    } catch {}
  }
  save() {
    const p = this.player
    const s: Save = {
      money: Math.round(p.money),
      mission: this.missions.index,
      found: this.found,
      ammo: [0, p.ammo[1], p.ammo[2]],
      jump: this.bestJump,
    }
    try {
      localStorage.setItem(SAVE, JSON.stringify(s))
    } catch {}
  }
  static wipe() {
    try {
      localStorage.removeItem(SAVE)
    } catch {}
  }

  addVehicle(spec: Spec, x: number, y: number, z: number, yaw: number, color?: string) {
    const v = new Vehicle(this.phys, this.scene, spec, x, y + groundY(x, z), z, yaw, color)
    this.vehicles.push(v)
    this.byHandle.set(v.body.handle, v)
    return v
  }
  removeVehicle(v: Vehicle) {
    const i = this.vehicles.indexOf(v)
    if (i < 0) return
    this.vehicles.splice(i, 1)
    this.byHandle.delete(v.body.handle)
    if (v.parkingId >= 0) this.parked.delete(v.parkingId)
    v.dispose()
  }

  earn(n: number, why = '') {
    this.player.money = Math.max(0, this.player.money + n)
    this.hud.cash(n, why)
  }

  probe(o: THREE.Vector3, d: THREE.Vector3, skip: Human) {
    const hit = this.phys.cast(o.x, o.y, o.z, d.x, d.y, d.z, 160, LAYER.WORLD | LAYER.CAR, this.player.car?.body)
    let t = hit ? hit.timeOfImpact : 160
    let human: Human | null = null
    const v = new THREE.Vector3()
    for (const h of this.humans) {
      if (h === skip || h.hidden || h.dead) continue
      const y = h.downFor > 0 ? 0.3 : 1
      v.set(h.pos.x - o.x, 0, h.pos.z - o.z)
      const flat = Math.hypot(d.x, d.z) || 1e-4
      const along = (v.x * d.x + v.z * d.z) / flat
      const off = Math.abs(v.x * d.z - v.z * d.x) / flat
      const tt = along / flat
      if (along < 0 || off > 0.36 || tt > t) continue
      if (Math.abs(o.y + d.y * tt - h.pos.y - y) > (h.downFor > 0 ? 0.45 : 0.95)) continue
      t = tt
      human = h
    }
    const body = !human && hit ? hit.collider.parent() : null
    return { point: o.clone().addScaledVector(d, t), human, vehicle: body ? this.byHandle.get(body.handle) : undefined }
  }

  fire(from: THREE.Vector3, dir: THREE.Vector3, by: Human, damage: number) {
    const mine = by === this.player.human
    const r = this.probe(from, dir, by)
    this.fx.tracer(from, r.point)
    this.audio.shot(from)
    if (r.human) {
      if (r.human === this.player.human) this.player.hurt(damage)
      else if (mine) this.damageHuman(r.human, damage, true)
    } else if (r.vehicle) {
      r.vehicle.health -= damage * 0.35
      if (mine) r.vehicle.age = Math.max(r.vehicle.age, 1)
      if (r.vehicle === this.player.car && !mine) this.player.hurt(damage * 0.4)
    }
    if (mine) {
      this.peds.scare(from.x, from.z, 45)
      this.police.crime(0.12, this.police.level ? 0 : 1)
    }
  }

  damageHuman(h: Human, n: number, mine: boolean) {
    h.health -= n
    if (mine) {
      this.peds.scare(h.pos.x, h.pos.z, 25)
      if (!this.missions.isTarget(h)) this.police.crime(h.look.cap ? 0.7 : 0.35, h.look.cap ? 2 : 1)
    }
    if (h.health > 0 || h.dead) return
    h.dead = true
    if (mine && Math.random() < 0.7) this.drop('cash', h.pos.x, h.pos.z, 10 + Math.floor(Math.random() * 50))
    if (mine && h.armed) this.drop('ammo', h.pos.x + 0.6, h.pos.z, 12)
  }

  drop(kind: Pickup['kind'], x: number, z: number, value: number, life = 40) {
    const g =
      kind === 'cash'
        ? new THREE.BoxGeometry(0.42, 0.1, 0.24)
        : kind === 'ammo'
          ? new THREE.BoxGeometry(0.34, 0.24, 0.24)
          : new THREE.SphereGeometry(0.42, 16, 12).scale(1, 1.08, 0.95)
    const m = new THREE.Mesh(
      g,
      new THREE.MeshBasicNodeMaterial({ color: { cash: '#8fe0b0', ammo: '#ffc65a', daruma: '#e5392a' }[kind] }),
    )
    if (kind === 'daruma') {
      const face = new THREE.Mesh(
        new THREE.SphereGeometry(0.3, 12, 10).scale(1, 0.8, 0.5),
        new THREE.MeshBasicNodeMaterial({ color: '#f6e7c8' }),
      )
      face.position.set(0, 0.08, 0.27)
      m.add(face)
      for (const s of [-1, 1]) {
        const eye = new THREE.Mesh(
          new THREE.SphereGeometry(0.07, 8, 6),
          new THREE.MeshBasicNodeMaterial({ color: '#141414' }),
        )
        eye.position.set(s * 0.12, 0.12, 0.41)
        m.add(eye)
      }
    }
    m.position.set(x, groundY(x, z) + 0.6, z)
    this.scene.add(m)
    this.pickups.push({ m, x, z, kind, value, life })
  }

  private daruma() {
    this.city.collectibles.forEach(([x, z], i) => {
      if (!this.found.includes(i)) this.drop('daruma', x, z, i, Infinity)
    })
  }

  private use() {
    const p = this.player
    if (p.car) {
      if (Math.abs(p.car.speed) < 25) p.exit()
      return
    }
    if (p.human.downFor > 0 || p.human.dead) return
    let best: Vehicle | null = null
    let bd = 3.6
    for (const v of this.vehicles) {
      if (v.wrecked || v.sunk) continue
      const d = dist2(v.pos.x, v.pos.z, p.pos.x, p.pos.z) - v.spec.L * 0.2
      if (d < bd && Math.abs(v.speed) < 8) {
        bd = d
        best = v
      }
    }
    if (!best) return
    const v = best
    const locals = v.driver === 'ai'
    if (locals) {
      if (v.siren || v.spec.id === 'police') return
      const h = this.peds.eject(v.pos.x + v.left.x * 1.9, v.pos.z + v.left.z * 1.9)
      h.vel.set(v.left.x * 2, 2, v.left.z * 2)
      this.peds.scare(v.pos.x, v.pos.z, 20)
      this.police.crime(0.45)
    } else if (v.spec.id === 'police') this.police.crime(0.5, 2)
    if (v.parkingId >= 0) {
      this.parked.delete(v.parkingId)
      v.parkingId = -1
    }
    p.enter(v)
    this.hud.toast(v.spec.name, STATIONS[this.audio.station], 2.2)
  }

  /** The player is out of the fight: fade, move to the hospital or police station, and charge for it. */
  down(why: 'hurt' | 'booked') {
    if (this.busy) return
    this.busy = true
    const p = this.player
    p.health = Math.max(0, p.health)
    if (why === 'hurt') p.human.dead = !p.car
    this.missions.fail(why === 'hurt' ? 'You were knocked out.' : 'You were arrested.')
    this.hud.scene(
      why === 'hurt' ? 'Out cold' : 'Booked',
      why === 'hurt' ? 'Port Hospital sends its bill: ¥100' : 'The fine is ¥150, and they kept your ammo',
    )
    setTimeout(() => {
      if (p.car) p.exit()
      this.police.clear()
      this.strays.forEach((s) => s.remove())
      this.strays = []
      const at = why === 'hurt' ? PLACES.hospital : PLACES.police
      p.place(at.x, at.z + 8, 0)
      p.camYaw = 0
      p.health = 100
      p.money = Math.max(0, p.money - (why === 'hurt' ? 100 : 150))
      if (why === 'booked') p.ammo = [Infinity, 12, 0]
      this.busy = false
      this.save()
    }, 2600)
  }

  private shops() {
    const p = this.player
    const at = (k: keyof typeof PLACES, r = 7) => dist2(p.pos.x, p.pos.z, PLACES[k].x, PLACES[k].z) < r
    const e = this.input.tapped('KeyE')
    const buy = (cost: number, go: () => void, what: string) => {
      if (!e) return
      if (p.money < cost) return this.hud.toast('Not enough cash', `You need ¥${cost}.`)
      this.earn(-cost)
      go()
      this.audio.chime()
      this.hud.toast(what, '', 2)
    }
    if (at('spray') && p.car) {
      this.farePrompt = '<b>E</b> Respray and repair, lose the police · ¥200'
      buy(
        200,
        () => {
          const v = p.car!
          v.repaint(pick(['#d9502e', '#1f5f8b', '#2f6b57', '#e0a526', '#f0efe9', '#6d3a5c', '#262a2d']))
          v.health = 100
          this.police.clear()
        },
        'Fresh paint',
      )
    } else if (at('shop') && !p.car) {
      this.farePrompt = '<b>E</b> Vest, SMG and ammunition · ¥250'
      buy(
        250,
        () => {
          p.armor = 100
          p.ammo[1] += 48
          p.ammo[2] += 120
          p.weapon = 2
        },
        'Kitted out',
      )
    } else if (at('hospital') && !p.car && p.health < 100) {
      this.farePrompt = '<b>E</b> Patch up · ¥40'
      buy(40, () => (p.health = 100), 'Good as new')
    }
  }

  private parking() {
    if ((this.parkTimer += STEP) < 0.4) return
    this.parkTimer = 0
    const p = this.player.pos
    this.city.parking.forEach((s, i) => {
      const d = dist2(s.x, s.z, p.x, p.z)
      const v = this.parked.get(i)
      if (!v && d < 150 && d > 30 && !this.vehicles.some((o) => dist2(o.pos.x, o.pos.z, s.x, s.z) < 6)) {
        const n = this.addVehicle(SPECS[pick(TRAFFIC_MIX)], s.x, 0.03, s.z, s.yaw)
        n.parkingId = i
        this.parked.set(i, n)
      }
    })
    for (const v of [...this.vehicles]) {
      if (v.pinned || v.driver !== 'none' || v === this.player.car) continue
      if (dist2(v.pos.x, v.pos.z, p.x, p.z) > (v.wrecked || v.sunk ? 90 : 185)) this.removeVehicle(v)
    }
  }

  private carEffects(v: Vehicle) {
    const mine = v === this.player.car
    if (v.impact) {
      const hard = v.impact
      this.audio.crash(v.pos, hard)
      v.health -= Math.max(0, hard - 3) * (mine ? 1.5 : 1.1)
      this.fx.sparks(
        v.pos.x + v.fwd.x * v.spec.L * 0.4,
        v.pos.y + 0.6,
        v.pos.z + v.fwd.z * v.spec.L * 0.4,
        Math.min(16, hard * 1.6),
      )
      if (mine) {
        this.player.shake = Math.min(0.5, hard * 0.03)
        if (hard > 13) this.player.hurt((hard - 13) * 2.4)
        const near = this.vehicles.find((o) => o !== v && dist2(o.pos.x, o.pos.z, v.pos.x, v.pos.z) < 6)
        if (near && hard > 5) this.police.crime(near.siren ? 0.4 : 0.14)
      }
    }
    const v2 = v.vel.x ** 2 + v.vel.z ** 2
    if (v2 > 12) {
      const speed = Math.sqrt(v2)
      const s = this.city.smash(
        v.pos.x + v.fwd.x * v.spec.L * 0.32 * Math.sign(v.speed),
        v.pos.z + v.fwd.z * v.spec.L * 0.32 * Math.sign(v.speed),
        v.vel.x,
        v.vel.z,
        v.spec.W * 0.6,
      )
      if (s) {
        this.audio.crash(v.pos, s.kind === 'lamp' ? 9 : 4)
        this.fx.sparks(s.x, 1, s.z, 8, s.kind === 'vending' ? '#7fe3ff' : '#ffb04a')
        if (s.kind === 'vending' && mine) this.drop('cash', s.x, s.z, 25)
        if (s.kind === 'lamp') v.body.setLinvel({ x: v.vel.x * 0.88, y: v.vel.y, z: v.vel.z * 0.88 }, true)
      }
      const rel = new THREE.Vector3()
      for (const h of this.humans) {
        if (h.hidden || h.dead || h.downFor > 0.4) continue
        if (Math.abs(h.pos.x - v.pos.x) > 5 || Math.abs(h.pos.z - v.pos.z) > 5) continue
        v.local(h.pos, rel)
        if (Math.abs(rel.x) > v.spec.W / 2 + 0.25 || Math.abs(rel.z) > v.spec.L / 2 + 0.3 || Math.abs(rel.y) > 1.6)
          continue
        h.vel.set(
          v.vel.x * 0.75 + v.left.x * Math.sign(rel.x) * 2,
          2 + speed * 0.22,
          v.vel.z * 0.75 + v.left.z * Math.sign(rel.x) * 2,
        )
        h.downFor = 1.6
        this.audio.thud(h.pos)
        if (h === this.player.human) {
          this.player.vel.copy(h.vel)
          this.player.hurt(speed * 2.2)
        } else this.damageHuman(h, speed * (mine ? 5 : 3), mine)
      }
    }
    if (v.slip > 0.35 && v.grounded > 2 && v2 > 9) {
      for (const s of [-1, 1]) {
        const x = v.pos.x - v.fwd.x * v.spec.base * 0.5 + v.left.x * s * v.spec.W * 0.42
        const z = v.pos.z - v.fwd.z * v.spec.base * 0.5 + v.left.z * s * v.spec.W * 0.42
        this.fx.skidMark(x, v.pos.y + 0.045, z, Math.atan2(v.vel.x, v.vel.z), Math.max(0.3, Math.sqrt(v2) * STEP * 1.6))
        if (Math.random() < v.slip * 0.4) this.fx.smoke(x, v.pos.y + 0.25, z, '#c9c8c2')
      }
    }
    if (!v.wrecked && v.health < 35 && Math.random() < 0.12)
      this.fx.smoke(v.pos.x + v.fwd.x * 1.4, v.pos.y + 1.1, v.pos.z + v.fwd.z * 1.4, '#4a4845', 0.24, 2)
    if (!v.wrecked && v.health <= 0 && !v.sunk) {
      v.burning += STEP
      this.fx.fire(v.pos.x + v.fwd.x * 1.3, v.pos.y + 1, v.pos.z + v.fwd.z * 1.3)
      if (v.burning > 4) this.explode(v)
    } else if (v.wrecked && Math.random() < 0.06) this.fx.smoke(v.pos.x, v.pos.y + 1.2, v.pos.z, '#2c2a28', 0.4, 2.4)
  }

  private explode(v: Vehicle) {
    v.wreck()
    v.pinned = false
    if (v.driver === 'ai') v.driver = 'none'
    this.fx.explosion(v.pos.x, v.pos.y, v.pos.z)
    this.audio.boom(v.pos)
    this.peds.scare(v.pos.x, v.pos.z, 60)
    v.body.applyImpulse({ x: 0, y: v.spec.mass * 7, z: 0 }, true)
    v.body.applyTorqueImpulse({ x: v.spec.mass * 2, y: 0, z: v.spec.mass * 3 }, true)
    const p = this.player
    const near = dist2(p.pos.x, p.pos.z, v.pos.x, v.pos.z)
    if (p.car === v) p.hurt(400)
    else if (near < 9) p.hurt((9 - near) * 9)
    p.shake = Math.max(p.shake, Math.max(0, 1 - near / 50))
    for (const h of [...this.humans]) {
      const d = dist2(h.pos.x, h.pos.z, v.pos.x, v.pos.z)
      if (h === p.human || d > 7 || h.dead) continue
      h.vel.set((h.pos.x - v.pos.x) * 1.5, 6, (h.pos.z - v.pos.z) * 1.5)
      h.downFor = 2
      this.damageHuman(h, 90 - d * 8, false)
    }
    for (const o of this.vehicles) {
      const d = dist2(o.pos.x, o.pos.z, v.pos.x, v.pos.z)
      if (o === v || d > 8) continue
      o.health -= (8 - d) * 12
      o.body.applyImpulse(
        {
          x: ((o.pos.x - v.pos.x) / d) * o.spec.mass * 5,
          y: o.spec.mass * 3,
          z: ((o.pos.z - v.pos.z) / d) * o.spec.mass * 5,
        },
        true,
      )
    }
  }

  private jumps() {
    const v = this.player.car
    const a = this.air
    if (v && v.grounded === 0 && !v.sunk) {
      if (a.t === 0) {
        a.x = v.pos.x
        a.z = v.pos.z
      }
      a.t += STEP
      a.d = dist2(v.pos.x, v.pos.z, a.x, a.z)
    } else if (a.t > 0) {
      if (v && a.t > 0.85 && a.d > 14 && v.grounded > 0) {
        const m = Math.round(a.d)
        const record = m > this.bestJump
        if (record) this.bestJump = m
        this.earn(m * 3, `${m} m jump${record ? ', new best' : ''}`)
      }
      a.t = 0
    }
  }

  private collect(dt: number) {
    const p = this.player
    this.pickups = this.pickups.filter((k) => {
      k.life -= dt
      k.m.rotation.y += dt * 2
      k.m.position.y += Math.sin(this.time * 3 + k.x) * 0.004
      const got = dist2(k.x, k.z, p.pos.x, p.pos.z) < (p.car ? 2.2 : 1.3) && Math.abs(p.pos.y - k.m.position.y) < 2.5
      if (!got && k.life > 0) return true
      this.scene.remove(k.m)
      if (!got) return false
      this.audio.chime()
      if (k.kind === 'cash') this.earn(k.value)
      if (k.kind === 'ammo') {
        p.ammo[1] += k.value
        this.hud.toast(`${k.value} rounds`, '', 1.6)
      }
      if (k.kind === 'daruma') {
        this.found.push(k.value)
        this.fx.confetti(k.x, p.pos.y + 1, k.z, '#ff6a4a')
        this.earn(100, `Daruma ${this.found.length} of ${this.city.collectibles.length}`)
        if (this.found.length === this.city.collectibles.length) this.earn(2500, 'Every daruma found')
        this.save()
      }
      return false
    })
  }

  private fixed(f: Frame) {
    const p = this.player
    if (!this.demo) {
      p.step(this.busy ? { ...f, x: 0, y: 0, fire: false, jump: false } : f)
      this.police.step()
      this.missions.step()
      this.jumps()
    }
    this.traffic.step()
    this.peds.step()
    this.strays = this.strays.filter((s) => {
      s.step(false, false)
      if (s.gone < 14 && dist2(s.h.pos.x, s.h.pos.z, p.pos.x, p.pos.z) < 120) return true
      s.remove()
      return false
    })
    for (const v of this.vehicles) v.step()
    for (const v of [...this.vehicles]) this.carEffects(v)
    this.parking()
    this.phys.world.step()
  }

  update(dt: number) {
    this.time += dt
    const f = this.input.read(dt)
    const p = this.player
    this.farePrompt = ''
    if (!this.demo) {
      p.look(f, dt)
      if (!this.busy) {
        if (this.input.tapped('KeyF')) this.use()
        if (this.input.tapped('KeyR') && p.car) this.hud.toast(this.audio.cycle(), '', 1.8)
        if (this.input.tapped('KeyH') && p.car) this.audio.horn(p.pos)
        for (let i = 0; i < 3; i++) if (this.input.tapped(`Digit${i + 1}`)) p.weapon = i
        const d = this.input.tapped('WheelDown') ? 1 : this.input.tapped('WheelUp') ? -1 : 0
        if (d)
          do p.weapon = (p.weapon + d + WEAPONS.length) % WEAPONS.length
          while (p.weapon && !p.ammo[p.weapon])
        this.shops()
        this.missions.input()
        if (!this.farePrompt && !p.car && !this.missions.prompt) {
          const near = this.vehicles.find(
            (v) => !v.wrecked && !v.siren && Math.abs(v.speed) < 8 && dist2(v.pos.x, v.pos.z, p.pos.x, p.pos.z) < 3.4,
          )
          if (near) this.farePrompt = `<b>F</b> Drive the ${near.spec.name}`
        }
      }
    }
    this.acc = Math.min(this.acc + dt, STEP * 5)
    while (this.acc >= STEP) {
      this.acc -= STEP
      this.fixed(f)
    }
    const alpha = this.acc / STEP
    for (const v of this.vehicles) v.render(alpha, this.time)
    if (this.demo) {
      const a = this.time * 0.03 + 2.2
      this.camera.position.set(Math.cos(a) * 178, 104 + Math.sin(a * 1.7) * 10, Math.sin(a) * 178)
      this.camera.lookAt(0, 18, 0)
    } else {
      p.camera(this.camera, alpha, dt)
      this.collect(dt)
    }
    this.city.update(dt)
    this.fx.update(dt)
    this.env.update(dt, this.demo ? new THREE.Vector3() : p.pos, this.camera)
    this.people.draw(this.humans, this.camera.position)

    const car = p.car
    const n = this.env.night
    headMat.color.set('#fff2d8').multiplyScalar(0.8 + n * 2.4)
    this.lamp.intensity = car && !car.wrecked ? n * 260 : 0
    if (car) {
      this.lamp.position.copy(car.group.position).addScaledVector(car.fwd, 1.9).y += 0.75
      this.lamp.target.position.copy(car.group.position).addScaledVector(car.fwd, 16)
    }
    let siren = 0
    for (const v of this.vehicles)
      if (v.siren) siren = Math.max(siren, 1 - dist2(v.pos.x, v.pos.z, p.pos.x, p.pos.z) / 150)
    const edge = Math.max(Math.abs(p.pos.x), Math.abs(p.pos.z)) - HALF
    this.audio.update(
      p.pos.x,
      p.pos.z,
      car && !this.demo
        ? { speed: car.speed, throttle: car.throttle, top: car.spec.top, slip: car.slip, heavy: car.spec.id === 'van' }
        : null,
      this.demo ? 0 : siren,
      Math.min(1, Math.max(0, 1 + edge / 120)),
    )
    if (!this.demo) {
      this.hud.update(dt, this.missions.prompt || this.farePrompt)
      if ((this.saveTimer += dt) > 15) {
        this.saveTimer = 0
        this.save()
      }
    }
    this.input.endFrame()
  }
}
