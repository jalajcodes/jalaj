import * as THREE from 'three/webgpu'
import { AudioEngine, STATIONS } from './audio'
import { Boats } from './boats'
import { Cheats } from './cheats'
import { Courses } from './courses'
import { Rooms } from './rooms'
import { City, PLACES } from './city'
import { HALF, LAYER, Physics, STEP, WATER_Y, dist2, groundY, pick, rand, wrapAngle } from './core'
import { Effects } from './effects'
import { Environment } from './environment'
import { Ghost, type Rival } from './ghost'
import { Highway } from './highway'
import type { Hud } from './hud'
import { Batch } from './geo'
import { Human, HumanRenderer, randomLook } from './humans'
import type { Frame, Input } from './input'
import { Missions } from './missions'
import { Fighter, Pedestrians } from './people'
import { Player, WEAPONS } from './player'
import { Police } from './police'
import { Rail, STOPS, TRACK_Z } from './rail'
import { Traffic } from './traffic'
import { SPECS, TRAFFIC_MIX, Vehicle, headMat, openTop, type Spec, type Tune } from './vehicle'

const SAVE = 'tokyo-bay-nights'
interface Pickup {
  m: THREE.Mesh
  x: number
  z: number
  kind: 'cash' | 'ammo' | 'daruma'
  value: number
  life: number
  /** Still flying out of someone's pocket. */
  toss?: THREE.Vector3
}
export interface Lap {
  time: number
  car: string
  /** Missing from laps saved when the Bay Loop was the only track. */
  track?: string
  /** 0 for a shadow race. */
  place: number
  /** The recorded path, for shadow races. */
  tape?: string
}
interface Save {
  laps?: Lap[]
  money: number
  mission: number
  found: number[]
  ammo: number[]
  jump: number
  /** From before there was more than one car to own. */
  tune?: Tune
  paint?: string
  owned?: Record<string, Owned>
  current?: string
  voyage?: number
  drift?: number
  race?: number
  wins?: Record<string, number>
}
interface Owned {
  tune: Tune
  paint: string
}
const stock = (paint: string): Owned => ({ tune: { engine: 0, tyres: 0, handling: 0 }, paint })
/** What Kuroda sells, cheapest first. */
export const SHOWROOM = [
  { id: 'coupe', cost: 0 },
  { id: 'scooter', cost: 300 },
  { id: 'kei', cost: 600 },
  { id: 'sedan', cost: 1200 },
  { id: 'naked', cost: 2400 },
  { id: 'roadster', cost: 3800 },
  { id: 'muscle', cost: 5500 },
  { id: 'sport', cost: 7500 },
  { id: 'superbike', cost: 9000 },
  { id: 'hyper', cost: 18000 },
]
export const PAINTS = ['#d9502e', '#1f5f8b', '#2f6b57', '#e0a526', '#f0efe9', '#6d3a5c', '#262a2d', '#4fb3b8']
export const UPGRADES: { id: keyof Tune; name: string; does: string; cost: number[] }[] = [
  { id: 'engine', name: 'Engine', does: 'Faster off the line, higher top speed', cost: [500, 1100, 2200] },
  { id: 'tyres', name: 'Tyres', does: 'More grip, much better in the rain', cost: [350, 800, 1600] },
  {
    id: 'handling',
    name: 'Brakes and steering',
    does: 'Stops sooner, turns in harder at speed',
    cost: [300, 700, 1400],
  },
]

const NOTES = new Batch()
  .box('#8fe0b0', 0, 0, 0, 0.42, 0.1, 0.22)
  .box('#fff6dc', 0, 0, 0, 0.1, 0.108, 0.228)
  .box('#5fb98a', 0, 0.052, 0, 0.36, 0.004, 0.16)
  .geometry()
const NOTES_MAT = new THREE.MeshBasicNodeMaterial({ vertexColors: true })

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
  highway!: Highway
  ghost!: Ghost
  rail!: Rail
  boats!: Boats
  courses!: Courses
  rooms!: Rooms
  cheats = new Cheats(this)
  humans: Human[] = []
  vehicles: Vehicle[] = []
  strays: Fighter[] = []
  found: number[] = []
  bestJump = 0
  bestDrift = 0
  /** Races won on each track, which sets how good the next rivals are. */
  wins: Record<string, number> = {}
  /** The five fastest laps of each track, quickest first. */
  laps: Lap[] = []
  /** Fastest run round the island by boat, in seconds. */
  voyage = 0
  /** The player's own car on the street, one of those they own. */
  mine: Vehicle | null = null
  owned: Record<string, Owned> = { coupe: stock('#d9502e') }
  current = 'coupe'
  drift = { score: 0, idle: 0, banked: 0, live: false }
  /** Keeps the player's car on the start line during a countdown. */
  held = false
  /** Set when the player asks for the tuning menu; the page opens it. */
  onGarage = () => {}
  /** Called when a Bay Loop race starts, and when its lap is finished. */
  onRace = () => {}
  /** The key that the hint on screen stands for. On a phone the hint itself is the button. */
  offer = ''
  onLap = (_: Lap, _rival?: Rival) => {}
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
  /** Stands in for the street lamps around the player, which are only painted on. */
  private street = new THREE.PointLight('#ffd9a8', 0, 42, 1.25)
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
    this.highway = new Highway(this.scene, this.phys, this.city.asphalt)
    this.rail = new Rail(this.scene, this.phys)
    this.ghost = new Ghost(this.scene)
    this.courses = new Courses(this.scene, this.phys, this.highway.loop, this.highway.start)
    this.rooms = new Rooms(this, this.scene, this.phys)
    this.boats = new Boats(this, this.scene, this.phys)
    this.phys.world.step()
    await progress(0.65, 'Opening the shops')
    this.fx = new Effects(this.scene)
    this.people = new HumanRenderer(this.scene)
    this.player = new Player(this)
    this.traffic = new Traffic(this)
    this.peds = new Pedestrians(this)
    this.police = new Police(this)
    this.missions = new Missions(this)
    this.scene.add(this.lamp, this.lamp.target, this.street)
    this.load()
    this.daruma()
    this.deliver(-192, 214, Math.PI * 0.5)
    this.addVehicle(SPECS.naked, -188, 0.2, 210.5, Math.PI * 0.5, '#1f5f8b').pinned = true
    this.boats.moor()
    // Made now so that their shaders are ready before the first door opens in play.
    for (const side of [-1, 1]) this.mine!.openDoor(side, 0)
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
      this.bestDrift = s.drift ?? 0
      this.wins = { loop: s.race ?? 0, ...s.wins }
      this.laps = s.laps ?? []
      this.voyage = s.voyage ?? 0
      if (s.paint) this.owned.coupe.paint = s.paint
      Object.assign(this.owned.coupe.tune, s.tune)
      for (const { id } of SHOWROOM) if (s.owned?.[id]) this.owned[id] = s.owned[id]
      if (s.current && this.owned[s.current]) this.current = s.current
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
      owned: this.owned,
      current: this.current,
      voyage: this.voyage,
      drift: this.bestDrift,
      wins: this.wins,
      laps: this.laps,
    }
    try {
      localStorage.setItem(SAVE, JSON.stringify(s))
    } catch {}
  }
  lapsOn(track: string) {
    return this.laps.filter((l) => (l.track ?? 'loop') === track)
  }
  best(track = 'loop'): Lap | undefined {
    return this.lapsOn(track)[0]
  }
  addLap(lap: Lap, rival?: Rival) {
    const { track = 'loop' } = lap
    const kept = [...this.lapsOn(track), lap].sort((a, b) => a.time - b.time).slice(0, 5)
    this.laps = [...this.laps.filter((l) => (l.track ?? 'loop') !== track), ...kept]
    this.save()
    this.onLap(lap, rival)
  }
  bigHeads() {
    return (this.people.bigHeads = !this.people.bigHeads)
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

  /** Puts a boat on the water. */
  launch(spec: Spec, x: number, z: number, yaw: number) {
    return this.addVehicle(spec, x, WATER_Y - 0.3 - groundY(x, z), z, yaw)
  }

  get tune() {
    return this.owned[this.current].tune
  }
  get paint() {
    return this.owned[this.current].paint
  }
  buy(id: string) {
    const offer = SHOWROOM.find((c) => c.id === id)
    if (!offer || this.owned[id] || this.player.money < offer.cost) return false
    this.earn(-offer.cost, SPECS[id].name)
    this.owned[id] = stock(SPECS[id].paints[0])
    this.audio.chime()
    this.choose(id)
    return true
  }
  /** Swaps the car on the street for another one the player owns, with them still at the wheel. */
  choose(id: string) {
    const was = this.mine
    if (!this.owned[id] || id === this.current) return
    this.current = id
    const p = this.player
    const driving = !!was && p.car === was
    if (driving) p.exit()
    const at = was ? { x: was.pos.x, z: was.pos.z, yaw: was.yaw } : { ...PLACES.tune, yaw: 0 }
    const v = this.deliver(at.x, at.z, at.yaw)
    if (driving) p.enter(v)
    this.save()
  }

  /** Brings the player's own car to a spot, repaired, building a new one if the old one is scrap. */
  deliver(x: number, z: number, yaw: number) {
    let v = this.mine
    if (v && (v.spec.id !== this.current || v.wrecked || v.sunk || !this.vehicles.includes(v))) {
      if (this.vehicles.includes(v)) this.removeVehicle(v)
      v = null
    }
    for (const o of [...this.vehicles])
      if (o !== v && o !== this.player.car && !o.pinned && dist2(o.pos.x, o.pos.z, x, z) < 5.5) this.removeVehicle(o)
    if (v) v.place(x, groundY(x, z) + 0.1, z, yaw)
    else v = this.addVehicle(SPECS[this.current], x, 0.1, z, yaw, this.paint)
    v.pinned = true
    v.health = 100
    v.tune = this.tune
    this.mine = v
    return v
  }

  upgrade(id: keyof Tune) {
    const u = UPGRADES.find((k) => k.id === id)!
    const cost = u.cost[this.tune[id]]
    if (cost === undefined || this.player.money < cost) return false
    this.earn(-cost, u.name)
    this.tune[id]++
    this.audio.chime()
    this.save()
    return true
  }
  respray(c: string) {
    this.owned[this.current].paint = c
    this.mine?.repaint(c)
    this.save()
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
    const rider = r.vehicle?.rider
    this.fx.tracer(from, r.point, !!r.human)
    if (r.human) this.fx.blood(r.point, dir, groundY(r.point.x, r.point.z))
    this.audio.shot(from)
    if (r.human) {
      if (r.human === this.player.human) this.player.hurt(damage)
      else if (mine) this.damageHuman(r.human, damage, true)
    } else if (r.vehicle && rider && r.point.y > r.vehicle.pos.y + 0.75) {
      this.fx.blood(r.point, dir, r.vehicle.pos.y)
      this.unseat(r.vehicle, 7)
      if (mine) this.police.crime(0.35, 1)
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
    this.spill(h)
    if (mine && h.armed) this.drop('ammo', h.pos.x + 0.6, h.pos.z, 12)
  }

  /** Whatever was in their pockets lands around them as a few bundles of notes. */
  private spill(h: Human) {
    const total = h.armed ? rand(60, 150) : rand(20, 90)
    const n = total > 90 ? 4 : total > 45 ? 3 : 2
    for (let i = 0; i < n; i++) {
      const k = this.drop('cash', h.pos.x, h.pos.z, Math.max(5, Math.round(total / n / 5) * 5), 60)
      const a = (i / n) * Math.PI * 2 + rand(-0.5, 0.5)
      k.m.position.y = h.pos.y + 1
      k.toss = new THREE.Vector3(Math.sin(a) * rand(1.2, 2.2), rand(2.5, 4), Math.cos(a) * rand(1.2, 2.2))
    }
  }

  drop(kind: Pickup['kind'], x: number, z: number, value: number, life = 40) {
    const g =
      kind === 'cash'
        ? NOTES
        : kind === 'ammo'
          ? new THREE.BoxGeometry(0.34, 0.24, 0.24)
          : new THREE.SphereGeometry(0.42, 16, 12).scale(1, 1.08, 0.95)
    const m = new THREE.Mesh(
      g,
      kind === 'cash' ? NOTES_MAT : new THREE.MeshBasicNodeMaterial({ color: kind === 'ammo' ? '#ffc65a' : '#e5392a' }),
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
    const k: Pickup = { m, x, z, kind, value, life }
    this.pickups.push(k)
    return k
  }

  private daruma() {
    this.city.collectibles.forEach(([x, z], i) => {
      if (!this.found.includes(i)) this.drop('daruma', x, z, i, Infinity)
    })
  }

  private use() {
    const p = this.player
    if (p.car) {
      if (Math.abs(p.car.speed) < 25) p.leave()
      return
    }
    if (p.move || p.human.downFor > 0 || p.human.dead || p.riding) return
    let best: Vehicle | null = null
    let bd = 3.6
    for (const v of this.vehicles) {
      if (v.wrecked || v.sunk) continue
      if (Math.abs(v.pos.y - p.pos.y) > 2.5) continue
      const d = dist2(v.pos.x, v.pos.z, p.pos.x, p.pos.z) - v.spec.L * 0.2
      if (d < bd && Math.abs(v.speed) < 8) {
        bd = d
        best = v
      }
    }
    if (!best) return
    const v = best
    if (v.spec.boat) {
      this.claim(v, 1)
      return p.enter(v)
    }
    if (v.driver === 'ai') {
      if (v.siren || v.spec.id === 'police') return
      v.taken = true
    }
    if (v.parkingId >= 0) {
      this.parked.delete(v.parkingId)
      v.parkingId = -1
    }
    p.climb(v)
  }

  /** The moment the player has the door open: whoever was driving comes out. */
  claim(v: Vehicle, side: number) {
    if (v.taken) {
      v.taken = false
      const rider = v.rider
      v.rider = null
      const h = this.peds.eject(v.pos.x + v.left.x * side * 1.9, v.pos.z + v.left.z * side * 1.9, v.pos.y, rider?.look)
      h.vel.set(v.left.x * side * 2, 2, v.left.z * side * 2)
      h.yaw = v.yaw
      this.peds.scare(v.pos.x, v.pos.z, 20)
      this.police.crime(0.45)
    } else if (v.spec.id === 'police') this.police.crime(0.5, 2)
    this.hud.toast(v.spec.name, STATIONS[this.audio.station], 2.2)
  }

  /** Throws whoever is riding a bike off it. */
  private unseat(v: Vehicle, hard: number) {
    if (v === this.player.car) return this.player.thrown(hard)
    if (!v.rider) return
    const look = v.rider.look
    v.rider = null
    v.driver = 'none'
    v.taken = v.siren = false
    v.fallen = true
    const h = this.peds.eject(v.pos.x, v.pos.z, v.pos.y, look)
    h.pos.y = v.pos.y + 0.8
    h.yaw = v.yaw
    h.vel.copy(v.lastVel).multiplyScalar(0.5).y = 3 + hard * 0.12
    h.downFor = 1.8
    this.damageHuman(h, hard * 3, false)
  }

  /** Gives every bike in traffic somebody to ride it. */
  private riders() {
    for (const v of this.vehicles) {
      if (!v.spec.bike || v === this.player.car) continue
      const ridden = v.driver === 'ai' || v.taken
      if (ridden && !v.rider) {
        v.rider = new Human(randomLook())
        v.carry(v.rider, true)
      } else if (!ridden) v.rider = null
    }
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
      p.halt()
      if (p.car) p.exit()
      p.alight()
      this.rooms.clear()
      this.police.clear()
      this.strays.forEach((s) => s.remove())
      this.strays = []
      const at = why === 'hurt' ? PLACES.hospital : PLACES.police
      p.place(at.x, at.z + 8, 0)
      p.camYaw = 0.6
      p.health = 100
      this.deliver(at.x + 5.5, at.z + 13, Math.PI / 2)
      p.money = Math.max(0, p.money - (why === 'hurt' ? 100 : 150))
      if (why === 'booked') p.ammo = [Infinity, 12, 0]
      this.busy = false
      this.save()
      setTimeout(
        () => this.hud.toast(`Kuroda dropped off your ${SPECS[this.current].name}`, 'It is parked right outside.', 5),
        700,
      )
    }, 2600)
  }

  private shops() {
    const p = this.player
    const at = (k: keyof typeof PLACES, r = 7) => dist2(p.pos.x, p.pos.z, PLACES[k].x, PLACES[k].z) < r
    const e = this.input.tapped('KeyE')
    this.farePrompt = this.rooms.offer(e)
    if (this.farePrompt || this.rooms.inside) return
    const buy = (cost: number, go: () => void, what: string) => {
      if (!e) return
      if (p.money < cost) return this.hud.toast('Not enough cash', `You need ¥${cost}.`)
      this.earn(-cost)
      go()
      this.audio.chime()
      this.hud.toast(what, '', 2)
    }
    if (p.riding) {
      this.farePrompt = `Next stop: ${STOPS[this.rail.dir > 0 ? 1 : 0].name}`
      return
    }
    const stop = this.rail.at
    const near = STOPS.findIndex((s) => Math.abs(p.pos.x - s.x) < 29)
    if (!p.car && near >= 0 && p.pos.z > TRACK_Z + 1.4 && p.pos.z < TRACK_Z + 6 && p.pos.y > 0.7) {
      const to = STOPS[1 - near].name
      if (stop !== near) this.farePrompt = `The next train to ${to} is on its way`
      else {
        this.farePrompt = `<b>E</b> Ride to ${to} · ¥20`
        buy(20, () => p.board(this.rail), `To ${to}`)
      }
    } else if (at('tune', 6)) {
      if (this.missions.active) this.farePrompt = 'Finish the job before you tune the car'
      else if (this.mine && p.car === this.mine) {
        this.farePrompt = '<b>E</b> Tune or change your car'
        if (e) this.onGarage()
      } else if (!p.car && (!this.mine || dist2(this.mine.pos.x, this.mine.pos.z, p.pos.x, p.pos.z) > 14)) {
        this.farePrompt = `<b>E</b> Have your ${SPECS[this.current].name} brought here`
        if (e) this.deliver(PLACES.tune.x + 6, PLACES.tune.z + 2, 0)
      } else this.farePrompt = `Drive your ${SPECS[this.current].name} onto the bay to tune it`
    } else if (at('spray') && p.car) {
      this.farePrompt = '<b>E</b> Respray and repair, lose the police · ¥200'
      buy(
        200,
        () => {
          const v = p.car!
          if (v === this.mine) this.respray(pick(PAINTS))
          else v.repaint(pick(PAINTS))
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
    const { safe } = this.cheats
    if (v.impact) {
      const hard = v.impact
      this.audio.crash(v.pos, hard)
      const mark = this.player.car
      const rammed = !mine && v.pinned && mark && dist2(mark.pos.x, mark.pos.z, v.pos.x, v.pos.z) < 7
      const ramming =
        mine && this.vehicles.some((o) => o !== v && o.pinned && dist2(o.pos.x, o.pos.z, v.pos.x, v.pos.z) < 7)
      v.health -= Math.max(0, hard - (rammed ? 2 : 3)) * (ramming ? 0.4 : mine ? 0.7 : rammed ? 4.5 : 1.1)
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
        if (near && hard > 5 && v.lastVel.length() > near.lastVel.length()) this.police.crime(near.siren ? 0.4 : 0.14)
      }
    }
    if (mine && safe && !v.wrecked) v.health = 100
    if (v.spec.bike && v.impact > 8) this.unseat(v, v.impact)
    const v2 = v.vel.x ** 2 + v.vel.z ** 2
    if (v.spec.boat && v.grounded && v.speed > 4)
      for (const side of [-1, 1])
        if (Math.random() < v.speed / 45)
          this.fx.smoke(
            v.pos.x - v.fwd.x * v.spec.L * 0.46 + v.left.x * side * v.spec.W * 0.4,
            WATER_Y + 0.15,
            v.pos.z - v.fwd.z * v.spec.L * 0.46 + v.left.z * side * v.spec.W * 0.4,
            '#dcecef',
            0.14 + v.speed * 0.004,
            0.9,
          )
    const s = v2 > 0.25 && !v.spec.boat ? this.city.smash(v) : null
    if (s) {
      const heavy = s.kind === 'lamp' || s.kind === 'vending'
      this.audio.crash(v.pos, s.kind === 'lamp' ? 9 : 4)
      this.fx.sparks(s.x, v.pos.y + 1, s.z, 8, s.kind === 'vending' ? '#7fe3ff' : '#ffb04a')
      if (s.kind === 'vending' && mine) this.drop('cash', s.x, s.z, 25)
      if (heavy) {
        const k = v.spec.bike ? 0.6 : 0.88
        v.body.setLinvel({ x: v.vel.x * k, y: v.vel.y, z: v.vel.z * k }, true)
        if (v.spec.bike && v2 > 64) this.unseat(v, Math.sqrt(v2) * 0.6)
      }
    }
    if (v2 > 12) {
      const speed = Math.sqrt(v2)
      const rel = new THREE.Vector3()
      for (const h of this.humans) {
        if (h.hidden || h.dead || h.downFor > 0.4 || h.mount || h.sit > 0) continue
        if (Math.abs(h.pos.x - v.pos.x) > 5 || Math.abs(h.pos.z - v.pos.z) > 5) continue
        v.local(h.pos, rel)
        if (
          Math.abs(rel.x) > v.spec.W / 2 + 0.25 ||
          Math.abs(rel.z) > v.spec.L / 2 + 0.3 ||
          Math.abs(rel.y) > 1.6 ||
          rel.y > 0.6
        )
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
      for (const s of v.spec.bike ? [0] : [-1, 1]) {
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
    if (v && !v.spec.boat && v.grounded === 0 && !v.sunk) {
      if (a.t === 0) {
        a.x = v.pos.x
        a.z = v.pos.z
      }
      a.t += STEP
      a.d = dist2(v.pos.x, v.pos.z, a.x, a.z)
    } else if (a.t > 0) {
      if (v && a.t > 0.85 && a.d > 14 && v.grounded > 0) {
        const m = Math.round(a.d)
        const record = m > this.bestJump && !this.cheats.unfair
        if (record) this.bestJump = m
        this.earn(m * 3, `${m} m jump${record ? ', new best' : ''}`)
      }
      a.t = 0
    }
  }

  private drifting() {
    const v = this.player.car
    const d = this.drift
    if (!v || v.spec.boat || v.wrecked || v.sunk) {
      d.score = d.idle = 0
      d.live = false
      return
    }
    const flat = Math.hypot(v.vel.x, v.vel.z)
    const angle = Math.abs(wrapAngle(Math.atan2(v.vel.x, v.vel.z) - v.yaw))
    d.live = v.grounded >= 3 && flat > 8 && angle > 0.2 && angle < 1.7
    if (v.impact > 5) {
      if (d.score > 60) this.hud.toast('Drift lost', 'You have to keep it off the walls.', 1.8)
      d.score = d.idle = 0
      return
    }
    if (d.live) {
      d.score += flat * Math.min(angle, 0.9) * STEP * 14
      d.idle = 0
    } else if (d.score > 0 && (d.idle += STEP) > 0.8) {
      const points = Math.round(d.score)
      d.score = d.idle = 0
      if (points < 60) return
      d.banked += points
      const record = points > this.bestDrift && !this.cheats.unfair
      if (record) this.bestDrift = points
      this.earn(Math.round(points / 12), `${points} point drift${record ? ', new best' : ''}`)
    }
  }

  private collect(dt: number) {
    const p = this.player
    this.pickups = this.pickups.filter((k) => {
      k.life -= dt
      k.m.rotation.y += dt * 2
      if (k.toss) {
        k.toss.y -= 14 * dt
        k.m.position.addScaledVector(k.toss, dt)
        k.x = k.m.position.x
        k.z = k.m.position.z
        const y = groundY(k.x, k.z) + 0.45
        if (k.toss.y < 0 && k.m.position.y < y) {
          k.m.position.y = y
          k.toss = undefined
        }
        return true
      }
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
    for (const h of this.humans) {
      h.prev.copy(h.pos)
      h.prevYaw = h.yaw
    }
    if (!this.demo) {
      p.step(this.busy || this.held ? { ...f, x: 0, y: 0, fire: false, jump: false, brake: this.held || f.brake } : f)
      if (p.riding?.stopped && this.rail.dwell < 14.5 && this.rail.dwell > 12) p.alight()
      this.police.step()
      this.missions.step()
      this.jumps()
      this.drifting()
      this.highway.step(this)
      this.boats.step()
      this.rooms.step()
    }
    this.rail.step(this)
    this.traffic.step()
    this.peds.step()
    this.strays = this.strays.filter((s) => {
      s.step(false, false)
      if (s.gone < 14 && dist2(s.h.pos.x, s.h.pos.z, p.pos.x, p.pos.z) < 120) return true
      s.remove()
      return false
    })
    this.riders()
    for (const v of this.vehicles) {
      v.turbo = this.cheats.turbo && v === p.car
      v.step()
    }
    for (const v of [...this.vehicles]) this.carEffects(v)
    this.parking()
    this.phys.world.step()
  }

  update(dt: number) {
    this.time += dt
    const p = this.player
    this.input.drive(!!p.car && !this.demo)
    const f = this.input.read(dt)
    const room = this.rooms.inside
    if (room) {
      f.fire = f.aim = false
      p.weapon = 0
    }
    this.farePrompt = ''
    if (!this.demo) {
      p.look(f, dt)
      if (!this.busy) {
        if (this.input.tapped('KeyF') && !room) this.use()
        if (this.input.tapped('KeyR') && p.car) this.hud.toast(this.audio.cycle(), '', 1.8)
        if (this.input.tapped('KeyH') && p.car) this.audio.horn(p.pos, p.car.spec.mass)
        for (let i = 0; i < 3; i++) if (this.input.tapped(`Digit${i + 1}`)) p.weapon = i
        const d = this.input.tapped('WheelDown') ? 1 : this.input.tapped('WheelUp') ? -1 : 0
        if (d)
          do p.weapon = (p.weapon + d + WEAPONS.length) % WEAPONS.length
          while (p.weapon && !p.ammo[p.weapon])
        if (!this.missions.offering) this.shops()
        this.missions.input()
        if (!this.farePrompt && !p.car && !p.move && !this.missions.prompt) {
          const near = this.vehicles.find(
            (v) =>
              !v.wrecked &&
              !v.siren &&
              Math.abs(v.speed) < 8 &&
              Math.abs(v.pos.y - p.pos.y) < 2.5 &&
              dist2(v.pos.x, v.pos.z, p.pos.x, p.pos.z) < 3.4,
          )
          if (near && !p.riding)
            this.farePrompt = `<b>F</b> ${near.spec.bike ? 'Ride' : near.spec.boat ? 'Board' : 'Drive'} the ${near.spec.name}`
        }
      }
    }
    this.acc = Math.min(this.acc + dt, STEP * 5)
    while (this.acc >= STEP) {
      this.acc -= STEP
      this.fixed(f)
    }
    const alpha = this.acc / STEP
    for (const v of this.vehicles) {
      v.render(alpha, this.time, this.camera.position)
      if (v.slammed) {
        v.slammed = false
        this.audio.door(v.pos, false)
      }
    }
    this.rail.render(alpha, this.time, dt)
    Vehicle.wet = this.env.wet
    this.traffic.target = this.missions.course?.street ? 0 : p.pos.y > 5 ? 14 : 28
    if (this.demo) {
      const a = this.time * 0.03 + 2.2
      this.camera.position.set(Math.cos(a) * 178, 104 + Math.sin(a * 1.7) * 10, Math.sin(a) * 178)
      this.camera.lookAt(0, 18, 0)
    } else {
      p.camera(this.camera, alpha, dt)
      this.collect(dt)
    }
    this.ghost.render(alpha, p.pos, this.camera.position)
    this.city.update(dt)
    this.fx.update(dt)
    this.env.update(dt, this.demo ? new THREE.Vector3() : p.pos, this.camera)
    if (p.car && openTop(p.car.spec)) p.car.settle(p.human)
    const riders = this.vehicles.flatMap((v) => v.rider ?? [])
    this.people.draw([...this.humans, ...riders, ...this.rooms.people], this.camera.position, alpha)

    const car = p.car
    const n = this.env.night
    headMat.color.set('#fff2d8').multiplyScalar(0.8 + n * 2.4)
    this.lamp.intensity = car && !car.wrecked ? n * 340 : 0
    this.street.intensity = this.demo ? 0 : n * 30
    this.street.position.set(p.pos.x + 1.5, p.pos.y + 7.5, p.pos.z + 1.5)
    this.street.color.set('#ffd9a8')
    const bulb = this.rooms.light
    if (bulb) {
      this.street.position.set(bulb.x, bulb.y, bulb.z)
      this.street.color.set(bulb.color)
      this.street.intensity = bulb.strength
    }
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
        ? {
            id: car.spec.id,
            speed: car.speed,
            throttle: car.throttle,
            top: car.spec.top,
            slip: car.slip,
          }
        : null,
      this.demo ? 0 : siren * (room ? 0.3 : 1),
      room ? 0 : Math.min(1, Math.max(0, 1 + edge / 120)),
      this.env.rain * (room ? 0.25 : 1),
    )
    const [hx, hz] = [Math.sin(p.camYaw), Math.cos(p.camYaw)]
    const heard = this.demo
      ? []
      : this.vehicles
          .filter((v) => v !== car && v.driver === 'ai' && !v.wrecked && !v.sunk)
          .map((v) => {
            const [x, y, z] = [v.pos.x - p.pos.x, v.pos.y - p.pos.y, v.pos.z - p.pos.z]
            const far = Math.hypot(x, y * 1.5, z) || 1
            return {
              key: v,
              id: v.spec.id,
              far,
              side: (z * hx - x * hz) / far,
              closing: ((p.vel.x - v.vel.x) * x + (p.vel.z - v.vel.z) * z) / far,
              speed: v.speed,
              throttle: v.throttle,
              top: v.spec.top,
            }
          })
    this.audio.traffic(heard, car ? 0.6 : 0.9)
    if (!this.demo) {
      const prompt = this.missions.prompt || this.farePrompt
      const key = prompt.match(/^<b>(\w)<\/b> /)
      const offer = key ? `Key${key[1]}` : ''
      if (offer !== this.offer) document.getElementById('prompt')!.classList.toggle('tap', !!offer)
      this.offer = offer
      this.hud.update(dt, this.input.touch && key ? prompt.slice(key[0].length) : prompt)
      if ((this.saveTimer += dt) > 15) {
        this.saveTimer = 0
        this.save()
      }
    }
    this.input.endFrame()
  }
}
