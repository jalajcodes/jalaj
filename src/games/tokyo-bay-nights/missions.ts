import * as THREE from 'three/webgpu'
import { PLACES } from './city'
import { STEP, dist2, groundY, nodeAt } from './core'
import type { Game } from './game'
import type { Human } from './humans'
import { Fighter } from './people'
import { Driver } from './traffic'
import { SPECS, type Vehicle } from './vehicle'

type Script = Generator<void, void, void>
class Failed extends Error {}
export interface Target {
  x: number
  z: number
  kind: 'goal' | 'contact' | 'enemy'
}

export class Missions {
  index = 0
  prompt = ''
  objective = ''
  title = ''
  clock: number | null = null
  targets: Target[] = []
  private script: Script | null = null
  private fighters: Fighter[] = []
  private cars: Vehicle[] = []
  private beacon: THREE.Mesh
  private beaconMat: THREE.MeshBasicNodeMaterial
  private accept = false
  private fare = false
  private failure = ''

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

  private light(x: number, z: number, color: string, r = 1) {
    this.beacon.visible = true
    this.beacon.position.set(x, groundY(x, z), z)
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
        g.hud.banner('Job failed', e.message, false)
        g.audio.chime(false)
        this.reset()
      }
      this.accept = false
      return
    }

    this.targets = []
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
          ? 'Kuroda: "The street is ours again. Go and see the sea, Mika."'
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
    this.clock = null
    this.title = ''
    this.game.strays.push(...this.fighters)
    this.fighters = []
    for (const c of this.cars) c.pinned = false
    this.cars = []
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
    o: { r?: number; car?: Vehicle; stop?: boolean; quiet?: boolean } = {},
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
        this.targets = [{ x, z, kind: 'goal' }]
        this.light(x, z, '#56d6e0', r / 2.6)
        if (dist2(x, z, p.pos.x, p.pos.z) < r && (!o.stop || p.vel.length() < 2.5)) {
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
      [8, 280],
    ]
    this.clock = 100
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
    this.clock = 118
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
    v.health = 130
    const d = new Driver(v, [3, 4], [4, 4])
    d.mode = 'flee'
    let shown = false
    while (v.health > 25 && !v.wrecked && !v.sunk) {
      const away = dist2(v.pos.x, v.pos.z, g.player.pos.x, g.player.pos.z)
      if (away < 110) shown = true
      d.tx = g.player.pos.x
      d.tz = g.player.pos.z
      if (shown) d.roads(g)
      else {
        v.throttle = 0
        v.handbrake = true
      }
      if (shown && away > 330) throw new Failed('Shiraishi got away.')
      this.objective = shown ? 'Ram or shoot the white Hinode until it stops' : 'Find Shiraishi near the shrine'
      this.targets = [{ x: v.pos.x, z: v.pos.z, kind: 'enemy' }]
      yield
    }
    v.driver = 'none'
    g.police.crime(0, 4)
    g.hud.toast('You have the deeds', 'Every patrol car in the city knows your name.')
    yield* this.reach('Get to the end of the long pier', PLACES.pier.x, PLACES.pier.z, { r: 5 })
    g.police.clear()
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
