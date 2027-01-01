import * as THREE from 'three/webgpu'
import { CURB, LAYER, Physics, RAPIER, STEP, dist2, groups, nodeAt } from './core'
import type { Game } from './game'
import { Batch, board } from './geo'
import { uNight } from './environment'
import { vec3 } from 'three/tsl'

export const TRACK_Z = 280
export const STOPS = [
  { x: -280, name: 'Kaigan' },
  { x: 120, name: 'Minato' },
]
const CROSSINGS = [1, 2, 3, 4, 5].map(nodeAt)
const CAR = 18
const HALF_TRAIN = 27.6
const TOP = 17
const ACC = 1.7

interface Gate {
  x: number
  arms: THREE.Object3D[]
  lights: THREE.Mesh[]
  down: number
}

/** A three-car train shuttling between two stations, with gates where it crosses the streets. */
export class Rail {
  x = STOPS[0].x
  dir = 1
  speed = 0
  dwell = 9
  /** Keeps the train waiting at Kaigan until a job lets it go. */
  hold = false
  private cars: { body: RAPIER.RigidBody; mesh: THREE.Group; o: number }[] = []
  private gates: Gate[] = []
  private prev = this.x
  private bell = 0
  private on = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(4, 0.3, 0.15) })
  private off = new THREE.MeshBasicNodeMaterial({ color: '#4a1510' })

  constructor(
    private scene: THREE.Scene,
    private phys: Physics,
  ) {
    this.line()
    this.train()
  }

  get stopped() {
    return this.speed === 0
  }
  /** Index of the station the train is standing at, or -1. */
  get at() {
    return this.stopped ? STOPS.findIndex((s) => Math.abs(s.x - this.x) < 1) : -1
  }

  private line() {
    const b = new Batch()
    const z = TRACK_Z
    for (let i = 0; i < 6; i++) {
      const cx = nodeAt(i) + 40
      b.box('#6d6a63', cx, CURB + 0.03, z, 64, 0.08, 4.4)
      for (let x = cx - 31.5; x < cx + 32; x += 1.3) b.box('#4c4036', x, CURB + 0.08, z, 0.28, 0.1, 2.5)
      for (const o of [-0.72, 0.72]) b.box('#a9adad', cx, CURB + 0.17, z + o, 64, 0.12, 0.09)
      for (const px of [cx - 22, cx + 22]) {
        b.cyl('#66706f', px, 3.4, z - 2.7, 0.1, 0.14, 6.6, 6)
        b.box('#66706f', px, 6.5, z - 1.2, 0.1, 0.1, 3.2)
        this.phys.box(px, 3, z - 2.7, 0.14, 3, 0.14)
      }
    }
    b.box('#23282a', (nodeAt(0) + nodeAt(6)) / 2, 6.1, z, 464, 0.04, 0.04)
    for (const x of CROSSINGS) {
      b.box('#3a3d3f', x, 0.05, z, 15.6, 0.09, 4.4)
      for (const o of [-0.72, 0.72]) b.box('#a9adad', x, 0.1, z + o, 16, 0.05, 0.09)
      const arms: THREE.Object3D[] = []
      const lights: THREE.Mesh[] = []
      for (const s of [-1, 1]) {
        const px = x + s * 8.6
        const pz = z - s * 4.6
        b.cyl('#e0b23a', px, 1.6, pz, 0.09, 0.11, 3.2, 6)
        this.phys.pole(px, 1.6, pz, 0.11, 1.6, 0.11)
        for (const turn of [0.75, -0.75]) {
          const cross = new THREE.BoxGeometry(1.5, 0.2, 0.05).rotateZ(turn)
          b.add(cross, '#f0c23c', px, 3.2, pz)
        }
        const arm = new THREE.Group()
        const g = new Batch()
        for (let k = 0; k < 8; k++) g.box(k % 2 ? '#1c1c1c' : '#f0c23c', -s * (0.5 + k), 0, 0, 1, 0.12, 0.08)
        arm.add(new THREE.Mesh(g.geometry(), new THREE.MeshStandardNodeMaterial({ vertexColors: true })))
        arm.position.set(px, 1, pz)
        arm.userData.side = s
        this.scene.add(arm)
        arms.push(arm)
        for (const o of [-0.4, 0.4]) {
          const l = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), this.off)
          l.position.set(px + o, 2.5, pz)
          this.scene.add(l)
          lights.push(l)
        }
      }
      this.gates.push({ x, arms, lights, down: 0 })
    }
    STOPS.forEach((s) => {
      const y = CURB
      b.box('#b3b0a6', s.x, y + 0.45, z + 3.65, 56, 0.9, 3.8)
      b.box('#e0b23a', s.x, y + 0.91, z + 2.1, 56, 0.03, 0.35)
      this.phys.box(s.x, y + 0.45, z + 3.65, 28, 0.45, 1.9)
      for (const e of [-1, 1])
        for (const [k, h] of [
          [0.4, 0.6],
          [1.2, 0.3],
        ]) {
          b.box('#9c998f', s.x + e * (28 + k), y + h / 2, z + 3.65, 0.8, h, 3.8)
          this.phys.box(s.x + e * (28 + k), y + h / 2, z + 3.65, 0.4, h / 2, 1.9)
        }
      for (const o of [-18, -6, 6, 18]) b.box('#5d6a6c', s.x + o, y + 2.5, z + 4.9, 0.16, 3.2, 0.16)
      b.box('#35505a', s.x, y + 4.15, z + 3.9, 44, 0.16, 3.8)
      for (const o of [-12, 0, 12]) b.box('#7a4a30', s.x + o, y + 1.3, z + 5, 3, 0.1, 0.6)
      const sign = board(s.name === 'Kaigan' ? '海岸駅 KAIGAN' : 'みなと駅 MINATO', 7, 1.3, '#f3efe2', '#19324f')
      sign.position.set(s.x, y + 3.2, z + 4.7)
      sign.rotation.y = Math.PI
      this.scene.add(sign)
    })
    const lamps = new THREE.MeshBasicNodeMaterial()
    lamps.colorNode = vec3(0.5).add(vec3(1.4, 1.3, 1.1).mul(uNight)) as any
    for (const s of STOPS) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(40, 0.06, 0.2), lamps)
      m.position.set(s.x, CURB + 4.03, z + 3.4)
      this.scene.add(m)
    }
    const m = new THREE.Mesh(b.geometry(), new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8 }))
    m.castShadow = m.receiveShadow = true
    this.scene.add(m)
  }

  private train() {
    const glass = new THREE.MeshBasicNodeMaterial()
    glass.colorNode = vec3(0.14, 0.2, 0.23).add(vec3(1, 0.85, 0.58).mul(uNight)) as any
    const paint = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.4 })
    for (const o of [-18.4, 0, 18.4]) {
      const g = new Batch()
      g.box('#d9dcda', 0, 2.1, 0, CAR, 2.7, 2.8)
      g.box('#1f8a78', 0, 1.35, 0, CAR + 0.02, 0.5, 2.84)
      g.box('#aeb4b3', 0, 3.55, 0, CAR - 0.6, 0.3, 2.3)
      g.box('#2a2f31', 0, 0.55, 0, CAR - 1.4, 0.6, 2.2)
      for (const x of [-6, 0, 6]) g.box('#b9bfbd', x, 1.95, 0, 1.4, 2.2, 2.87)
      const group = new THREE.Group()
      const body = new THREE.Mesh(g.geometry(), paint)
      body.castShadow = body.receiveShadow = true
      group.add(body)
      for (const x of [-7.6, -3, 3, 7.6]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x) > 5 ? 1.6 : 4, 0.95, 2.86), glass)
        w.position.set(x, 2.55, 0)
        group.add(w)
      }
      if (o) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1, 2.2), glass)
        w.position.set(Math.sign(o) * (CAR / 2 + 0.01), 2.55, 0)
        group.add(w)
      }
      this.scene.add(group)
      const rb = this.phys.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.x + o, 2.1, TRACK_Z),
      )
      this.phys.world.createCollider(
        RAPIER.ColliderDesc.cuboid(CAR / 2, 1.75, 1.42)
          .setCollisionGroups(groups(LAYER.WORLD, 0xffff))
          .setFriction(0.1),
        rb,
      )
      this.cars.push({ body: rb, mesh: group, o })
    }
  }

  /** Whether the street at x is shut because a train is due or passing. */
  closed(x: number) {
    if (x < CROSSINGS[0] - 5 || x > CROSSINGS[4] + 5) return false
    const ahead = (x - this.x) * this.dir - HALF_TRAIN
    if (ahead < -HALF_TRAIN * 2 - 5) return false
    if (this.stopped) return this.dwell < 6 && ahead < 70
    return ahead < 24 + this.speed * 5
  }
  /** Whether the train itself is across the street at x, or a moment away. */
  blocking(x: number) {
    if (x < CROSSINGS[0] - 5 || x > CROSSINGS[4] + 5) return false
    const ahead = (x - this.x) * this.dir - HALF_TRAIN
    return this.speed > 0 && ahead > -HALF_TRAIN * 2 - 3 && ahead < 8 + this.speed * 1.6
  }

  step(game: Game) {
    this.prev = this.x
    if (this.stopped) {
      if (!(this.hold && this.at === 0)) this.dwell -= STEP
      else this.dwell = Math.max(this.dwell, 6.5)
      if (this.dwell <= 0) this.speed = 0.02
    } else {
      const end = this.dir > 0 ? STOPS[1].x : STOPS[0].x
      const left = (end - this.x) * this.dir
      this.speed = Math.min(TOP, this.speed + ACC * STEP, Math.sqrt(2 * ACC * Math.max(0, left)) + 0.02)
      this.x += this.dir * this.speed * STEP
      if (left < 0.06) {
        this.x = end
        this.speed = 0
        this.dir *= -1
        this.dwell = 15
      }
    }
    for (const c of this.cars) c.body.setNextKinematicTranslation({ x: this.x + c.o, y: 2.1, z: TRACK_Z })
    if (this.speed > 1.5)
      for (const h of game.humans) {
        if (h.hidden || h.dead || h.downFor > 0.5 || h.mount) continue
        if (Math.abs(h.pos.z - TRACK_Z) > 1.8 || Math.abs(h.pos.x - this.x) > HALF_TRAIN + 0.4 || h.pos.y > 2.5)
          continue
        h.vel.set(this.dir * this.speed * 0.8, 5, (Math.sign(h.pos.z - TRACK_Z) || 1) * 6)
        h.downFor = 1.8
        game.audio.thud(h.pos)
        if (h === game.player.human) {
          game.player.vel.copy(h.vel)
          game.player.hurt(this.speed * 4)
        } else game.damageHuman(h, this.speed * 5, false)
      }
    const p = game.player.pos
    const near = this.gates.some((g) => this.closed(g.x) && dist2(g.x, TRACK_Z, p.x, p.z) < 70)
    if ((this.bell -= STEP) <= 0 && near) {
      this.bell = 0.42
      const g = this.gates.reduce((a, b) => (Math.abs(a.x - p.x) < Math.abs(b.x - p.x) ? a : b))
      game.audio.bell(g.x, TRACK_Z)
    }
  }

  render(alpha: number, time: number, dt: number) {
    const x = this.prev + (this.x - this.prev) * alpha
    for (const c of this.cars) c.mesh.position.set(x + c.o, 0, TRACK_Z)
    for (const g of this.gates) {
      const shut = this.closed(g.x)
      g.down = Math.max(0, Math.min(1, g.down + (shut ? dt : -dt) * 0.7))
      for (const a of g.arms) a.rotation.z = -a.userData.side * (1 - g.down) * 1.4
      g.lights.forEach((l, i) => (l.material = shut && Math.floor(time * 2.4) % 2 === i % 2 ? this.on : this.off))
    }
  }
}
