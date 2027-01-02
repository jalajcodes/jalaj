import * as THREE from 'three/webgpu'
import { GATES } from './boats'
import { PLACES } from './city'
import { STEP, WATER_Y, clamp, dist2, groundY, nodeAt } from './core'
import type { Course } from './courses'
import type { Game } from './game'
import type { Rival } from './ghost'
import type { Human } from './humans'
import { lapTime } from './laps'
import { Fighter } from './people'
import type { Runner } from './highway'
import { STOPS, TRACK_Z } from './rail'
import { GAP, MAX_SECONDS, pack } from './tape'
import { Driver } from './traffic'
import { SPECS, type Spec, type Vehicle } from './vehicle'

type Script = Generator<void, void, void>
class Failed extends Error {}
/** Seconds that a race which ended early can be run again with one press. */
const RETRY = 15
/** Seconds allowed for each timed job. */
const TIME = { noodles: 115, lap: 150, toll: 190, tail: 55, slide: 120, vans: 330 }
export interface Target {
  x: number
  z: number
  y?: number
  kind: 'goal' | 'contact' | 'enemy'
}

export class Missions {
  index = 0
  prompt = ''
  objective = ''
  title = ''
  clock: number | null = null
  /** Seconds into the current race lap. */
  lapClock: number | null = null
  targets: Target[] = []
  /** The recorded lap being raced, during a shadow race. */
  rival: Rival | null = null
  /** The track being raced on, from the countdown to the finish. */
  course: Course | null = null
  /** The car in the current race, and whether it is the player's own. */
  private entry: { spec: Spec; own: boolean } | null = null
  /** A race that ended early and can be run again. */
  private again: { course: Course; rival: Rival | null; spec: Spec; own: boolean; left: number } | null = null
  private script: Script | null = null
  private fighters: Fighter[] = []
  private cars: Vehicle[] = []
  private beacon: THREE.Mesh
  private beaconMat: THREE.MeshBasicNodeMaterial
  private accept = false
  private fare = false
  private failure = ''
  private rivals: Runner[] = []

  private list: { title: string; brief: string; pay: number; at: { x: number; z: number }; run: () => Script }[] = [
    {
      title: 'Cold start',
      brief:
        'Kuroda: "Mika, you owe me for that gearbox. A client left a yellow Hayate at the Seaside Hotel and never paid for it either. Bring it home."',
      pay: 400,
      at: PLACES.garage,
      run: () => this.coldStart(),
    },
    {
      title: 'Hot noodles',
      brief:
        'Kuroda: "My sister\'s ramen shop lost its delivery rider. Five bowls, five doors. Nobody pays for cold soup."',
      pay: 500,
      at: PLACES.garage,
      run: () => this.noodles(),
    },
    {
      title: 'Night lap',
      brief:
        'Kuroda: "The harbor racers say your coupe is a museum piece. One lap around the edge of town. Prove them wrong."',
      pay: 700,
      at: PLACES.garage,
      run: () => this.lap(),
    },
    {
      title: 'Loud neighbors',
      brief:
        'Kuroda: "Shiraishi wants every garage on this street, and his crew keeps the forged deeds in the container yard. Get the ledger. Buy a vest first."',
      pay: 900,
      at: PLACES.garage,
      run: () => this.yard(),
    },
    {
      title: 'Borrowed uniform',
      brief:
        'Kuroda: "The ledger is in police code. Their cars carry the decoder. Yes, I am asking you to steal a patrol car."',
      pay: 1000,
      at: PLACES.garage,
      run: () => this.patrol(),
    },
    {
      title: 'Last ferry',
      brief:
        'Kuroda: "Shiraishi is running for the ferry with the originals. Stop his car, then get to the long pier. The whole city will be looking for you."',
      pay: 2500,
      at: PLACES.garage,
      run: () => this.ferry(),
    },
    {
      title: 'Toll road',
      brief:
        'Kuroda: "Shiraishi made bail before breakfast. My niece Rin works the port and knows where he hides. Take the Bay Loop up and over, and hurry. She does not wait."',
      pay: 1200,
      at: PLACES.garage,
      run: () => this.tollRoad(),
    },
    {
      title: 'Wet ink',
      brief:
        'Rin: "His accountant drives a black Hinode and only meets when it rains. Follow him to the drop. Not too close, he checks his mirrors."',
      pay: 1300,
      at: PLACES.garage,
      run: () => this.tail(),
    },
    {
      title: 'Slide lesson',
      brief:
        'Rin: "Shiraishi settles everything with a race on the Loop. You drive like a courier. Show me 1,200 points of sideways and I will get you on the grid."',
      pay: 1300,
      at: PLACES.garage,
      run: () => this.slide(),
    },
    {
      title: 'Repo night',
      brief:
        'Kuroda: "Three of his vans are out tonight with parts from my shop. If I cannot have them, he cannot either. Put all three off the road."',
      pay: 1600,
      at: PLACES.garage,
      run: () => this.vans(),
    },
    {
      title: 'Beat the train',
      brief:
        'Rin: "His entry papers for the race are on the next train from Kaigan. Be at Minato before it is, and I will do the rest."',
      pay: 1600,
      at: PLACES.garage,
      run: () => this.express(),
    },
    {
      title: 'The Bay Loop',
      brief:
        'Shiraishi: "One lap. You win, I leave the bay and the garage is yours. You lose, I keep both. Bring something faster than an apology."',
      pay: 5000,
      at: PLACES.garage,
      run: () => this.duel(),
    },
  ]

  constructor(private game: Game) {
    this.beaconMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
    this.beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 2.6, 5, 28, 1, true).translate(0, 2.5, 0),
      this.beaconMat,
    )
    this.beacon.visible = false
    game.scene.add(this.beacon)
  }

  get active() {
    return !!this.script
  }
  get total() {
    return this.list.length
  }
  isTarget(h: Human) {
    return this.fighters.some((f) => f.h === h)
  }

  input() {
    this.accept = this.game.input.tapped('KeyE')
  }

  fail(why: string) {
    if (this.script) this.failure = why
  }

  /** Whether a shadow race can start now. */
  get free() {
    const g = this.game
    return !this.script && !g.police.level && !g.busy && !g.player.riding && !g.player.human.dead
  }

  /** Puts the player on the start line against a recorded lap. Returns false when the recording cannot be read. */
  race(rival: Rival) {
    const g = this.game
    const p = g.player
    const course = g.courses.get(rival.track)
    const { path, start } = course
    if (!this.free || !g.ghost.load(rival, path)) return false
    p.halt()
    const S = path.at(start, -4.1)
    if (p.car?.spec.boat || p.car?.wrecked || p.car?.sunk || (p.car && p.car.health <= 0)) p.exit()
    this.clearLine(S.x, S.z)
    if (!p.car)
      p.enter(
        g.addVehicle(
          Object.values(SPECS).find((s) => s.name === rival.car)!,
          S.x,
          0,
          S.z,
          S.yaw,
        ),
      )
    p.car!.place(S.x, S.y + 0.08, S.z, S.yaw)
    p.pos.copy(p.car!.pos)
    this.rival = rival
    this.fare = true
    this.begin(
      'Shadow race',
      `${course.name}. Beat ${rival.name}: ${lapTime(rival.time)} in the ${rival.car}.`,
      this.lapOf(course, [], () => {}),
    )
    return true
  }

  /** True while E means another go at a race, and not whatever is nearby. */
  get offering() {
    return !!this.again && this.free && !this.game.rooms.inside
  }

  /** Runs the last race again, in the same kind of car with its damage repaired. */
  private retry() {
    const g = this.game
    const p = g.player
    const { course, rival, spec, own } = this.again!
    this.again = null
    const S = course.path.at(course.start, -4.1)
    if (rival && !g.ghost.load(rival, course.path)) return
    p.halt()
    const old = p.car
    if (old) {
      // Getting out of a car that is still rolling would hurt.
      old.vel.set(0, 0, 0)
      p.exit()
      if (old !== g.mine) g.removeVehicle(old)
    }
    p.human.downFor = 0
    this.clearLine(S.x, S.z)
    const v = own ? g.deliver(S.x, S.z, S.yaw) : g.addVehicle(spec, S.x, 0, S.z, S.yaw)
    p.enter(v)
    v.place(S.x, S.y + 0.08, S.z, S.yaw)
    p.pos.copy(v.pos)
    this.rival = rival
    this.fare = true
    this.begin(
      rival ? 'Shadow race' : course.name,
      rival ? `Beat ${rival.name}: ${lapTime(rival.time)}.` : 'Same grid, another go.',
      rival ? this.lapOf(course, [], () => {}) : this.street(course),
    )
  }

  private clearLine(x: number, z: number) {
    const g = this.game
    for (const v of [...g.vehicles]) {
      if (v === g.player.car || dist2(v.pos.x, v.pos.z, x, z) > 8) continue
      if (v === g.mine) g.deliver(-192, 214, Math.PI * 0.5)
      else g.removeVehicle(v)
    }
  }

  private light(x: number, z: number, color: string, r = 1, y = groundY(x, z)) {
    this.beacon.visible = true
    this.beacon.position.set(x, y, z)
    this.beacon.scale.set(r, 1, r)
    this.beaconMat.color.set(color)
  }

  step() {
    const g = this.game
    const p = g.player
    this.prompt = ''
    this.beacon.visible = false
    for (const f of this.fighters) {
      const near = dist2(f.h.pos.x, f.h.pos.z, p.pos.x, p.pos.z) < 32
      if (near || f.h.health < 60) f.alert = true
      f.step(f.alert, true)
    }
    if (this.script) {
      try {
        if (this.failure) throw new Failed(this.failure)
        if (this.script.next().done) this.finish()
      } catch (e) {
        if (!(e instanceof Failed)) throw e
        const { course, rival, entry } = this
        const race = this.fare && course && entry
        g.hud.banner(race ? 'Race over' : 'Job failed', e.message, false)
        g.audio.chime(false)
        this.reset()
        if (race) this.again = { course, rival, ...entry, left: RETRY }
      }
      this.accept = false
      return
    }

    this.targets = []
    if (this.again && this.offering) {
      this.objective = ''
      this.prompt = '<b>E</b> Try again'
      if (this.accept) this.retry()
      else if ((this.again.left -= STEP) <= 0) this.again = null
      this.accept = false
      return
    }
    const m = this.list[this.index]
    this.objective = ''
    if (m && !g.police.level) {
      this.targets.push({ ...m.at, kind: 'contact' })
      this.objective = 'Meet Kuroda at the garage for the next job'
      this.light(m.at.x, m.at.z, '#ffb23e')
      if (dist2(m.at.x, m.at.z, p.pos.x, p.pos.z) < 3.4) {
        this.prompt = `<b>E</b> Start "${m.title}"`
        if (this.accept) this.begin(m.title, m.brief, m.run())
      }
    }
    const R = PLACES.race
    if (!this.script && !g.police.level && p.pos.y > 8 && dist2(R.x, R.z, p.pos.x, p.pos.z) < 16) {
      this.light(R.x, R.z, '#ffb23e', 2, p.pos.y - 0.2)
      this.prompt = p.car ? `<b>E</b> Race the Bay Loop · ${this.stakes('loop')}` : 'Bring a car to race the Bay Loop'
      if (this.accept && p.car) {
        this.fare = true
        this.begin(
          'Bay Loop',
          'One lap against three locals. Loose cars and wet bends are your problem.',
          this.street(g.courses.get('loop')),
        )
      }
    }
    for (const c of g.courses.list) {
      if (!c.street || this.script || g.police.level || p.pos.y > 4) continue
      if (dist2(c.line.x, c.line.z, p.pos.x, p.pos.z) > 9) continue
      this.light(c.line.x, c.line.z, '#ffb23e', 2)
      const ready = p.car && !p.car.spec.boat
      this.prompt = ready ? `<b>E</b> Race the ${c.name} · ${this.stakes(c.id)}` : `Bring a car to race the ${c.name}`
      if (this.accept && ready) {
        this.fare = true
        this.begin(
          c.name,
          'One lap against three locals. The streets are closed, so use all of the road.',
          this.street(c),
        )
      }
    }
    if (!this.script && !this.prompt && p.car?.spec.boat && !g.police.level && Math.abs(p.car.speed) < 8) {
      this.prompt = `<b>E</b> Race the clock round the island${g.voyage ? ` · best ${lapTime(g.voyage)}` : ''}`
      if (this.accept) {
        this.fare = true
        this.begin('Round the island', 'Pass between every pair of buoys and come all the way back.', this.buoys())
      }
    }
    if (!this.script && !this.prompt && p.car?.spec.id === 'taxi' && !g.police.level) {
      this.prompt = '<b>E</b> Start a taxi shift'
      if (this.accept) {
        this.fare = true
        this.begin('Taxi shift', 'Pick up fares and drop them off in time. Smooth and fast pays best.', this.taxi())
      }
    }
    this.accept = false
  }

  private begin(title: string, brief: string, s: Script) {
    this.title = title
    this.again = null
    this.failure = ''
    this.script = s
    this.game.hud.banner(title, brief, true)
    this.game.audio.chime()
  }

  private finish() {
    const g = this.game
    if (!this.fare) {
      const m = this.list[this.index]
      this.index++
      g.hud.banner(
        'Job done',
        this.index === this.list.length
          ? 'Kuroda: "He is gone, and the sign has your name on it too. Go and see the sea, Mika."'
          : m.title === 'Last ferry'
            ? 'Kuroda: "The street is ours again. For tonight."'
            : `${m.title} complete`,
        true,
      )
      g.earn(m.pay, m.title)
      g.save()
    }
    g.audio.chime()
    this.reset()
  }

  private reset() {
    this.script = null
    this.fare = false
    this.failure = ''
    this.clock = this.lapClock = null
    this.title = ''
    this.game.strays.push(...this.fighters)
    this.fighters = []
    for (const c of this.cars) c.pinned = false
    this.cars = []
    this.game.held = false
    this.game.env.forced = null
    this.game.rail.hold = false
    this.game.highway.target = 9
    for (const r of this.rivals) {
      if (this.course?.street) {
        this.game.traffic.drivers.push(this.game.traffic.adopt(r.v))
        continue
      }
      r.hold = false
      r.pace = 21
      r.corner = 9
      this.game.highway.runners.push(r)
    }
    this.rivals = []
    this.rival = this.course = this.entry = null
    this.game.courses.close(null)
    this.game.ghost.hide()
  }

  private car(spec: string, x: number, z: number, yaw: number, color?: string) {
    const g = this.game
    for (const v of [...g.vehicles]) if (v !== g.player.car && dist2(v.pos.x, v.pos.z, x, z) < 5) g.removeVehicle(v)
    const v = g.addVehicle(SPECS[spec], x, 0.05, z, yaw, color)
    v.pinned = true
    this.cars.push(v)
    return v
  }

  private tick() {
    if (this.clock === null) return
    const was = Math.ceil(this.clock)
    this.clock -= STEP
    if (this.clock < 10 && Math.ceil(this.clock) < was) this.game.audio.tick()
    if (this.clock <= 0) throw new Failed('You ran out of time.')
  }

  private *reach(
    text: string,
    x: number,
    z: number,
    o: { r?: number; car?: Vehicle; stop?: boolean; quiet?: boolean; y?: number } = {},
  ): Script {
    const p = this.game.player
    const r = o.r ?? 4
    for (;;) {
      if (o.car?.wrecked || o.car?.sunk) throw new Failed('The car was destroyed.')
      this.tick()
      const away = o.car && p.car !== o.car
      if (away) {
        this.objective = 'Get back in the car'
        this.targets = [{ x: o.car!.pos.x, z: o.car!.pos.z, kind: 'goal' }]
        this.light(o.car!.pos.x, o.car!.pos.z, '#56d6e0')
      } else if (o.quiet && this.game.police.level) {
        this.objective = 'Lose the police first'
        this.targets = []
      } else {
        this.objective = text
        const y = o.y ?? groundY(x, z)
        this.targets = [{ x, z, y, kind: 'goal' }]
        this.light(x, z, '#56d6e0', r / 2.6, y)
        if (dist2(x, z, p.pos.x, p.pos.z) < r && Math.abs(p.pos.y - y) < 6 && (!o.stop || p.vel.length() < 2.5)) {
          this.game.audio.chime()
          return
        }
      }
      yield
    }
  }

  private *coldStart(): Script {
    const v = this.car('sport', -262, 303, Math.PI / 2, '#e8a013')
    while (this.game.player.car !== v) {
      if (v.wrecked || v.sunk) throw new Failed('The car was destroyed.')
      this.objective = 'Take the yellow Hayate by the seaside hotels'
      this.targets = [{ x: v.pos.x, z: v.pos.z, kind: 'goal' }]
      this.light(v.pos.x, v.pos.z, '#56d6e0')
      yield
    }
    this.game.police.crime(0, 1)
    this.game.hud.toast('The alarm is going off', 'Shake the police, then bring the car home.')
    yield* this.reach('Bring the Hayate to Kuroda Motors', PLACES.garage.x, PLACES.garage.z + 4, {
      car: v,
      stop: true,
      quiet: true,
      r: 5,
    })
  }

  private *noodles(): Script {
    const v = this.car('kei', -178, 212, Math.PI / 2, '#f0efe8')
    const doors = [
      [-160, 168],
      [-88, 120],
      [-40, 168],
      [72, 200],
      [8, 258],
    ]
    this.clock = TIME.noodles
    for (let i = 0; i < doors.length; i++) {
      yield* this.reach(`Deliver the ramen (${i + 1} of ${doors.length})`, doors[i][0], doors[i][1], { car: v, r: 6 })
      this.clock += 16
      this.game.earn(40, 'Still hot')
    }
  }

  private *lap(): Script {
    const p = this.game.player
    const e = 320
    const gates = [
      [-160, e],
      [0, e],
      [160, e],
      [e, e - 6],
      [e, 160],
      [e, 0],
      [e, -160],
      [e - 6, -e],
      [160, -e],
      [0, -e],
      [-160, -e],
      [-e, -e + 6],
      [-e, -160],
      [-e, 0],
      [-e, 160],
      [-240, e],
    ]
    while (!p.car) {
      this.objective = 'Get in a fast car'
      this.targets = []
      yield
    }
    yield* this.reach('Drive to the start line', -240, e, { r: 8 })
    this.clock = TIME.lap
    for (let i = 0; i < gates.length; i++)
      yield* this.reach(`Gate ${i + 1} of ${gates.length}`, gates[i][0], gates[i][1], { r: 11 })
    this.game.earn(Math.round((this.clock ?? 0) * 10), 'Time bonus')
  }

  private *yard(): Script {
    const { x, z } = PLACES.yard
    for (const [dx, dz] of [
      [-8, 1],
      [2, -2],
      [9, 4],
      [-9, 16],
      [8, 17],
      [0, 27],
    ])
      this.fighters.push(new Fighter(this.game, x + dx, z + dz, 'crew', 0.35))
    while (this.fighters.some((f) => !f.h.dead)) {
      const left = this.fighters.filter((f) => !f.h.dead)
      this.objective = `Clear out Shiraishi's crew (${left.length} left)`
      this.targets = left.map((f) => ({ x: f.h.pos.x, z: f.h.pos.z, kind: 'enemy' }))
      yield
    }
    yield* this.reach('Grab the ledger', x, z + 1, { r: 2 })
    yield* this.reach('Take the ledger to Kuroda', PLACES.garage.x, PLACES.garage.z, { quiet: true })
  }

  private *patrol(): Script {
    const v = this.car('police', PLACES.police.x - 10, PLACES.police.z + 4, 0)
    while (this.game.player.car !== v) {
      if (v.wrecked || v.sunk) throw new Failed('The car was destroyed.')
      this.objective = 'Steal the patrol car outside police headquarters'
      this.targets = [{ x: v.pos.x, z: v.pos.z, kind: 'goal' }]
      this.light(v.pos.x, v.pos.z, '#56d6e0')
      yield
    }
    this.game.police.crime(0, 3)
    yield* this.reach('Bring the patrol car to Kuroda Motors', PLACES.garage.x, PLACES.garage.z + 4, {
      car: v,
      stop: true,
      quiet: true,
      r: 5,
    })
  }

  private *ferry(): Script {
    const g = this.game
    const v = this.car('sedan', nodeAt(3) + 30, nodeAt(4) - 3, Math.PI / 2, '#f3f2ee')
    v.health = 110
    const d = new Driver(v, [3, 4], [4, 4])
    d.mode = 'flee'
    let shown = false
    while (v.health > 25 && !v.wrecked && !v.sunk) {
      const away = dist2(v.pos.x, v.pos.z, g.player.pos.x, g.player.pos.z)
      if (away < 110) shown = true
      d.tx = g.player.pos.x
      d.tz = g.player.pos.z
      if (shown) {
        d.roads(g)
        if (away > 90 && v.speed > 9) v.throttle = Math.min(v.throttle, 0)
      } else {
        v.throttle = 0
        v.handbrake = true
      }
      if (shown && away > 420) throw new Failed('Shiraishi got away.')
      this.objective = shown ? 'Ram or shoot the white Hinode until it stops' : 'Find Shiraishi near the shrine'
      this.targets = [{ x: v.pos.x, z: v.pos.z, kind: 'enemy' }]
      yield
    }
    v.driver = 'none'
    // Ramming wears the car down, and the police run needs it in one piece.
    if (g.player.car) g.player.car.health = Math.max(g.player.car.health, 80)
    g.police.crime(0, 3)
    g.hud.toast('You have the deeds', 'The patrol cars know your name now.')
    yield* this.reach('Get to the end of the long pier', PLACES.pier.x, PLACES.pier.z, { r: 5 })
    g.police.clear()
  }

  private *needCar(): Script {
    while (!this.game.player.car || this.game.player.car.spec.boat) {
      this.objective = 'Get in a fast car'
      this.targets = []
      yield
    }
  }

  private *tollRoad(): Script {
    const { loop } = this.game.highway
    yield* this.needCar()
    this.clock = TIME.toll
    yield* this.reach('Take the ramp up to the Bay Loop', PLACES.ramp.x, PLACES.ramp.z, { r: 7 })
    for (const [x, z] of [
      [160, 440],
      [0, 498],
      [-160, 400],
      [-160, 200],
      [-240, 0],
      [-160, -200],
      [-40, -360],
    ]) {
      const p = loop.at(loop.locate(x, z).s)
      yield* this.reach('Follow the Bay Loop', p.x, p.z, { r: 12, y: p.y })
    }
    yield* this.reach('Stay left for the exit and come down', 330, -360, { r: 9 })
    yield* this.reach('Meet Rin in the container yard', PLACES.yard.x, PLACES.yard.z - 32, { r: 6, stop: true })
  }

  private *tail(): Script {
    const g = this.game
    g.env.forced = 1
    const v = this.car('sedan', nodeAt(3) + 24, nodeAt(5) + 3, -Math.PI / 2, '#17191c')
    v.health = 160
    const d = new Driver(v, [4, 5], [3, 5])
    d.cruise = 12.5
    let left = TIME.tail
    let close = 0
    let far = 0
    let started = false
    while (left > 0) {
      const away = dist2(v.pos.x, v.pos.z, g.player.pos.x, g.player.pos.z)
      if (v.wrecked || v.sunk || v.health < 130) throw new Failed('You hit him. The meeting is off.')
      if (away < 75) started = true
      if (started) {
        d.roads(g)
        left -= STEP
        close = away < 13 ? close + STEP : Math.max(0, close - STEP * 0.5)
        far = away > 105 ? far + STEP : 0
      } else {
        v.throttle = 0
        v.handbrake = true
      }
      if (close > 4) throw new Failed('He saw you in his mirrors.')
      if (far > 7) throw new Failed('You lost him.')
      this.objective = !started
        ? 'Find the black Hinode'
        : close > 0.8
          ? 'Too close. Drop back'
          : away > 80
            ? 'He is getting away. Close up'
            : `Follow the Hinode without being seen (${Math.ceil(left)} s)`
      this.targets = [{ x: v.pos.x, z: v.pos.z, kind: 'enemy' }]
      yield
    }
    const [x, z] = [v.pos.x, v.pos.z]
    v.driver = 'none'
    g.hud.toast('He has stopped', 'The papers are on the back seat.')
    yield* this.reach('Take the papers from the car', x, z, { r: 6 })
    yield* this.reach('Bring the papers to Kuroda', PLACES.garage.x, PLACES.garage.z, { quiet: true })
  }

  private *slide(): Script {
    const g = this.game
    yield* this.needCar()
    this.clock = TIME.slide
    const from = g.drift.banked
    for (;;) {
      this.tick()
      const got = g.drift.banked - from
      if (got >= 1200) return
      this.objective = `Drift: ${got.toLocaleString('en')} of 1,200. Turn in and tap ${this.game.input.touch ? 'Drift' : 'the handbrake'}`
      this.targets = []
      yield
    }
  }

  private *vans(): Script {
    const g = this.game
    const list = (
      [
        [2, 3, 3, 3],
        [6, 5, 5, 5],
        [4, 1, 4, 2],
      ] as const
    ).map(([a, b, c, e]) => {
      const [x0, z0, x1, z1] = [nodeAt(a), nodeAt(b), nodeAt(c), nodeAt(e)]
      const [dx, dz] = [Math.sign(x1 - x0), Math.sign(z1 - z0)]
      const v = this.car('van', x0 + dx * 24 + dz * 3, z0 + dz * 24 - dx * 3, Math.atan2(dx, dz), '#5b2f38')
      const d = new Driver(v, [a, b], [c, e])
      return { v, d }
    })
    this.clock = TIME.vans
    for (;;) {
      this.tick()
      const up = list.filter(({ v }) => v.health > 55 && !v.wrecked && !v.sunk)
      for (const { v, d } of list) {
        if (!up.some((u) => u.v === v)) {
          if (v.driver === 'ai') {
            v.driver = 'none'
            v.throttle = 0
            g.earn(100, 'Van stopped')
          }
          continue
        }
        const away = dist2(v.pos.x, v.pos.z, g.player.pos.x, g.player.pos.z)
        d.mode = v.health < 95 && away < 90 ? 'flee' : 'traffic'
        d.tx = g.player.pos.x
        d.tz = g.player.pos.z
        d.roads(g)
      }
      if (!up.length) break
      this.objective = `Ram or shoot Shiraishi's vans (${up.length} left)`
      this.targets = up.map(({ v }) => ({ x: v.pos.x, z: v.pos.z, kind: 'enemy' }))
      yield
    }
    this.clock = null
    yield* this.reach('Tell Kuroda it is done', PLACES.garage.x, PLACES.garage.z, { quiet: true })
  }

  private *express(): Script {
    const g = this.game
    const rail = g.rail
    rail.hold = true
    yield* this.needCar()
    yield* this.reach('Drive to the crossing by Kaigan station', -240, TRACK_Z - 24, { r: 8 })
    while (rail.at !== 0) {
      this.objective = 'Wait for the train to pull in at Kaigan'
      this.targets = [{ x: rail.x, z: TRACK_Z, kind: 'enemy' }]
      yield
    }
    rail.dwell = 3
    rail.hold = false
    g.hud.toast('The doors are closing', 'Get to Minato before the train does.')
    const x = 80
    const z = TRACK_Z + 34
    while (dist2(x, z, g.player.pos.x, g.player.pos.z) > 8) {
      if ((rail.at as number) === 1) throw new Failed('The train got there first.')
      this.objective = `Beat the train to Minato station (${Math.max(0, Math.round(STOPS[1].x - rail.x))} m left for it)`
      this.targets = [
        { x, z, kind: 'goal' },
        { x: rail.x, z: TRACK_Z, kind: 'enemy' },
      ]
      this.light(x, z, '#56d6e0', 2.8)
      yield
    }
  }

  private purse = (place: number, track: string) =>
    [0, 700 + (this.game.wins[track] ?? 0) * 150, 300, 100, 0][Math.min(place, 4)]
  private stakes(track: string) {
    const best = this.game.best(track)
    return `win ¥${this.purse(1, track).toLocaleString('en')}${best ? ` · best ${lapTime(best.time)}` : ''}`
  }

  /** One lap of a track from a standing start. Returns the finishing place through the callback. */
  private *lapOf(
    course: Course,
    grid: { spec: string; lane: number; pace: number; corner: number; color: string }[],
    done: (n: number) => void,
  ): Script {
    const g = this.game
    const p = g.player
    const { path: loop, start } = course
    const S = loop.at(start)
    yield* this.needCar()
    yield* this.reach(`Drive to the start line of the ${course.name}`, S.x, S.z, { r: 9, y: S.y })
    this.course = course
    if (course.street) {
      g.traffic.clear()
      g.courses.close(course.id)
    }
    const mine = p.car!
    this.entry = { spec: mine.spec, own: mine === g.mine }
    const spot = loop.at(start, -4.1)
    mine.place(spot.x, spot.y + 0.08, spot.z, spot.yaw)
    p.camYaw = spot.yaw
    if (!course.street) {
      for (const r of g.highway.runners) g.removeVehicle(r.v)
      g.highway.runners = []
    }
    this.clearLine(spot.x, spot.z)
    g.highway.target = 5
    for (const [i, r] of grid.entries()) {
      const run = g.highway.add(
        g,
        r.spec,
        start + (i === 2 ? 9 : 0),
        i === 2 ? 0 : r.lane,
        r.pace,
        r.corner,
        0,
        r.color,
        loop,
      )
      run.hold = true
      run.v.pinned = true
      this.cars.push(run.v)
      this.rivals.push(run)
    }
    g.held = true
    for (let n = 3; n > 0; n--) {
      g.hud.toast(String(n), '', 1.1)
      g.audio.tick()
      for (let k = 0; k < 60; k++) {
        this.objective = 'Get ready'
        this.targets = []
        for (const r of this.rivals) r.step(g)
        yield
      }
    }
    g.held = false
    g.hud.toast('Go', '', 1)
    g.onRace()
    g.audio.chime()
    const paces = this.rivals.map((r) => r.pace)
    for (const r of this.rivals) {
      r.hold = false
      r.total = 0
    }
    let total = 0
    let gain = 0
    this.lapClock = 0
    let at = loop.locate(p.pos.x, p.pos.z).s
    let off = 0
    let place = 1
    const tape: number[] = []
    const record = () => {
      const c = p.car ?? mine
      tape.push(...c.pos, ...c.quat)
    }
    const every = Math.round(GAP / STEP)
    let steps = 0
    let fair = true
    record()
    while (total < loop.length) {
      this.lapClock = ++steps * STEP
      fair &&= !g.cheats.unfair
      g.ghost.at(this.lapClock)
      if (p.car?.wrecked || p.car?.sunk) throw new Failed('The car was destroyed.')
      const here = loop.locate(p.pos.x, p.pos.z)
      const lost = here.away > 14 || Math.abs(here.y - p.pos.y) > 5 || !p.car
      if (!lost) {
        const step = loop.span(at, here.s)
        gain = Math.abs(step) < 60 ? step : 0
        total += gain
        at = here.s
      }
      off = lost ? off + STEP : 0
      if (off > 12) throw new Failed('You left the race.')
      this.rivals.forEach((r, i) => {
        r.pace = paces[i] * clamp(1 - (r.total - total) / 1400, 0.88, 1.07)
        r.step(g)
      })
      place = 1 + this.rivals.filter((r) => r.total > total).length
      if (steps % every === 0 || total >= loop.length) record()
      const next = loop.at(at + 90)
      this.targets = lost ? [{ ...loop.at(at), kind: 'goal' }] : [{ ...next, kind: 'goal' }]
      this.objective = lost
        ? 'Get back on the track'
        : `${this.standing(place, total)}, ${Math.max(0, Math.round(loop.length - total)).toLocaleString('en')} m to go`
      yield
    }
    // The line is crossed partway through a step.
    const time = this.lapClock - (gain > 0 ? ((total - loop.length) / gain) * STEP : 0)
    if (fair)
      g.addLap(
        {
          time,
          car: p.car!.spec.name,
          track: course.id,
          place: this.rival ? 0 : place,
          tape: time < MAX_SECONDS ? pack(tape) : undefined,
        },
        this.rival ?? undefined,
      )
    else g.hud.toast('Lap time not kept', 'A cheat was on during the race.', 6)
    done(place)
  }

  private standing(place: number, total: number) {
    if (!this.rival) return `Place ${place} of ${this.rivals.length + 1}`
    const gap = this.game.ghost.timeAt(total) - this.lapClock!
    if (Math.abs(gap) < 0.05) return `Level with ${this.rival.name}`
    return `${Math.abs(gap).toFixed(1)} s ${gap < 0 ? 'behind' : 'ahead of'} ${this.rival.name}`
  }

  private *street(course: Course): Script {
    const g = this.game
    const wins = g.wins[course.id] ?? 0
    const k = Math.min(4, wins)
    let place = 4
    const grid = [
      { spec: 'coupe', lane: 1, pace: 35 + k * 1.8, corner: 17 + k * 1.6, color: '#f0efe9' },
      { spec: k > 1 ? 'sport' : 'coupe', lane: 2, pace: 33 + k * 1.8, corner: 16 + k * 1.6, color: '#1f5f8b' },
      { spec: 'sport', lane: 0, pace: 37 + k * 1.8, corner: 18 + k * 1.6, color: '#0f7d83' },
    ]
    // The third rival starts a row ahead, so its lane is the player's.
    yield* this.lapOf(course, grid, (n) => (place = n))
    const won = this.purse(place, course.id)
    if (place === 1) g.wins[course.id] = wins + 1
    g.hud.banner(
      place === 1 ? 'You won' : `Place ${place}`,
      ['', 'Your rivals will be faster next time.', 'So close.', 'On the board, at least.', 'Bring a faster car.'][
        place
      ],
      place === 1,
    )
    if (won) g.earn(won, course.name)
    g.save()
  }

  private *duel(): Script {
    this.game.env.forced = 1
    let place = 2
    yield* this.lapOf(
      this.game.courses.get('loop'),
      [{ spec: 'sport', lane: 1, pace: 38, corner: 18, color: '#141518' }],
      (n) => (place = n),
    )
    if (place > 1) throw new Failed('Shiraishi crossed the line first.')
  }

  private *buoys(): Script {
    const g = this.game
    const p = g.player
    const boat = p.car!
    const n = GATES.length
    const ahead = ([x, z]: [number, number]) =>
      dist2(x, z, p.pos.x, p.pos.z) + ((x - p.pos.x) * boat.fwd.x + (z - p.pos.z) * boat.fwd.z > 0 ? 0 : 80)
    const first = GATES.reduce((a, b, i) => (ahead(b) < ahead(GATES[a]) ? i : a), 0)
    const gate = (i: number) => GATES[(first + i) % n]
    const far = GATES.reduce((t, _, i) => t + dist2(...gate(i), ...gate(i + 1)), 0)
    const limit = far / (boat.spec.top * 0.52)
    const at = (i: number, text: string) => this.reach(text, ...gate(i), { car: boat, r: 13, y: WATER_Y })
    yield* at(0, 'Go through the first gate to start the clock')
    this.clock = limit
    let fair = true
    for (let i = 1; i <= n; i++) {
      const leg = at(i, `Gate ${i} of ${n}`)
      while (!leg.next().done) {
        fair &&= !g.cheats.unfair
        yield
      }
    }
    const time = limit - this.clock!
    const record = fair && (!g.voyage || time < g.voyage)
    if (record) g.voyage = time
    g.hud.banner(`Home in ${lapTime(time)}`, record ? 'Your fastest run yet.' : 'The bay is yours.', true)
    g.earn(600 + Math.round((this.clock! / limit) * 1500), 'Round the island')
    g.save()
  }

  private *taxi(): Script {
    const g = this.game
    const cab = g.player.car!
    const spot = (min: number, max: number) => {
      for (let i = 0; i < 60; i++) {
        const x = nodeAt(1 + Math.floor(Math.random() * 7)) + 40
        const z = nodeAt(Math.floor(Math.random() * 9)) - 5
        const d = dist2(x, z, g.player.pos.x, g.player.pos.z)
        if (d > min && d < max) return { x, z, d }
      }
      return { x: 40, z: 75, d: 100 }
    }
    for (let n = 1; ; n++) {
      this.clock = null
      const a = spot(40, 170)
      yield* this.reach(`Pick up fare ${n}`, a.x, a.z, { car: cab, stop: true, r: 5 })
      const b = spot(150, 420)
      this.clock = 14 + b.d / 9
      const limit = this.clock
      yield* this.reach('Drop off your passenger', b.x, b.z, { car: cab, stop: true, r: 5 })
      const tip = Math.round((this.clock! / limit) * 60)
      g.earn(Math.round(30 + b.d * 0.35) + tip, tip > 25 ? 'Fare and a good tip' : 'Fare')
    }
  }
}
