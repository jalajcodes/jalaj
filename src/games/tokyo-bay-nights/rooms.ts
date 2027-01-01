import * as THREE from 'three/webgpu'
import { PIECE } from './body'
import { PLACES } from './city'
import { LAYER, STEP, dist2, type Physics } from './core'
import type { Game } from './game'
import { Batch, board } from './geo'
import { Human, randomLook, type Seat } from './humans'

/** Rooms are far above the city, out of sight, so that a building does not need to be hollow. */
const UP = 300
const STOOL: Seat = { hip: [0.72, 0], hands: [0.2, 1.08, 0.5], feet: [0.13, 0.22, 0.25], lean: 0.12 }

interface Spot {
  x: number
  z: number
  r: number
  text: string
  cost: number
  go: () => void
}
interface Room {
  id: 'ramen' | 'arcade'
  name: string
  /** Where the door is on the street, and the way out of it. */
  door: { x: number; z: number; nx: number; nz: number }
  size: [w: number, d: number]
  group: THREE.Group
  people: Human[]
  spots: Spot[]
  glow: [color: string, strength: number]
}

const glowing = (color: string, strength = 1) => {
  const m = new THREE.MeshBasicNodeMaterial()
  m.color.set(color).multiplyScalar(strength)
  return m
}

/** What is on the screens of the machines nobody can play. */
function screens() {
  return ['#5fe3d0', '#ffb23e', '#ff6f59', '#a7e35f'].map((c, k) => {
    const el = document.createElement('canvas')
    el.width = el.height = 64
    const g = el.getContext('2d')!
    g.fillStyle = '#0c1420'
    g.fillRect(0, 0, 64, 64)
    g.fillStyle = c
    for (let i = 0; i < 26; i++) g.fillRect(((i * (7 + k * 4)) % 15) * 4 + 2, ((i * (5 + k)) % 11) * 4 + 12, 3, 3)
    g.fillRect(28, 56, 9, 4)
    g.fillStyle = '#fff'
    g.fillRect(4, 3, 20, 3)
    const map = new THREE.CanvasTexture(el)
    map.colorSpace = THREE.SRGBColorSpace
    map.magFilter = THREE.NearestFilter
    return new THREE.MeshBasicNodeMaterial({ map })
  })
}

/** The places Mika can walk into. */
export class Rooms {
  inside: Room | null = null
  list: Room[]
  onPlay = () => {}
  private wood = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75 })

  constructor(
    private game: Game,
    private scene: THREE.Scene,
    private phys: Physics,
  ) {
    this.list = [this.ramen(), this.arcade()]
    for (const r of this.list) {
      r.group.position.set(r.door.x, UP, r.door.z)
      r.group.visible = false
      scene.add(r.group)
    }
  }

  get people() {
    return this.inside?.people ?? []
  }
  /** The middle of the ceiling of the room the player is in, and its light. */
  get light() {
    const r = this.inside
    return r && { x: r.door.x, y: UP + 2.6, z: r.door.z, color: r.glow[0], strength: r.glow[1] }
  }

  step() {
    for (const h of this.people) h.advance(STEP)
  }

  /** What the player can do where they stand, if it has to do with a room. */
  offer(press: boolean) {
    const g = this.game
    const p = g.player
    const room = this.inside
    if (!room) {
      if (p.car || p.move || p.riding || p.pos.y > 3) return ''
      const near = this.list.find((r) => dist2(r.door.x, r.door.z, p.pos.x, p.pos.z) < 2.6)
      if (!near) return ''
      if (g.police.level) return 'They will not let you in with the police behind you'
      if (g.missions.active) return 'Finish the job first'
      if (press) this.enter(near)
      return `<b>E</b> Go into ${near.name}`
    }
    const [x, z] = [p.pos.x - room.door.x, p.pos.z - room.door.z]
    if (z > room.size[1] / 2 - 1.5 && Math.abs(x) < 1.4) {
      if (press) this.leave()
      return '<b>E</b> Step outside'
    }
    const s = room.spots.find((o) => dist2(o.x, o.z, x, z) < o.r)
    if (!s) return ''
    if (press) {
      if (p.money < s.cost) g.hud.toast('Not enough cash', `You need ¥${s.cost}.`)
      else {
        g.earn(-s.cost)
        s.go()
      }
    }
    return `<b>E</b> ${s.text} · ¥${s.cost}`
  }

  private fade(then: () => void) {
    const g = this.game
    g.busy = true
    document.body.classList.add('fading')
    setTimeout(() => {
      then()
      g.busy = false
      document.body.classList.remove('fading')
    }, 280)
  }

  private show(r: Room | null) {
    if (this.inside) this.inside.group.visible = false
    this.inside = r
    this.game.env.indoors = !!r
    if (r) r.group.visible = true
  }

  enter(r: Room) {
    this.fade(() => {
      const p = this.game.player
      this.show(r)
      p.weapon = 0
      p.place(r.door.x, r.door.z + r.size[1] / 2 - 2.5, Math.PI, UP)
      p.camYaw = Math.PI
      p.camPitch = 0.15
    })
  }

  leave() {
    this.fade(() => {
      const r = this.inside!
      const { x, z, nx, nz } = r.door
      const p = this.game.player
      this.show(null)
      const yaw = Math.atan2(nx, nz)
      p.place(x + nx * 1.1, z + nz * 1.1, yaw)
      p.camYaw = yaw
    })
  }

  /** For when the player is taken somewhere else, like the hospital. */
  clear() {
    this.show(null)
  }

  /** Finds the front of the building at a place on the map, and hangs a sign over a door there. */
  private front(at: 'ramen' | 'arcade', nx: number, nz: number, sign: string, bg: string, fg: string) {
    const P = PLACES[at]
    const far = this.phys.cast(P.x + nx * 5, 1.6, P.z + nz * 5, -nx, 0, -nz, 14, LAYER.WORLD)?.timeOfImpact ?? 5
    const door = { x: P.x + nx * (5 - far), z: P.z + nz * (5 - far), nx, nz }
    const g = new THREE.Group()
    const b = new Batch()
    b.box('#2b2320', 0, 1.35, 0.04, 2.5, 2.7, 0.16)
    b.box('#7a5236', -1.2, 1.35, 0.1, 0.16, 2.7, 0.2)
    b.box('#7a5236', 1.2, 1.35, 0.1, 0.16, 2.7, 0.2)
    b.box('#7a5236', 0, 2.72, 0.1, 2.56, 0.16, 0.2)
    // The cloth strips of a noren hang over the top of the doorway.
    for (let i = 0; i < 4; i++) b.box(bg, -0.84 + i * 0.56, 2.3, 0.2, 0.52, 0.7, 0.03)
    const frame = new THREE.Mesh(b.geometry(), this.wood)
    const lit = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.9), glowing('#ffcf8a', 0.8))
    lit.position.set(0, 1, 0.13)
    const s = board(sign, 3.6, 0.8, bg, fg)
    s.position.set(0, 3.25, 0.22)
    g.add(frame, lit, s)
    g.position.set(door.x, 0.16, door.z)
    g.rotation.y = Math.atan2(nx, nz)
    this.scene.add(g)
    return door
  }

  private shell(
    b: Batch,
    door: Room['door'],
    [w, d]: [number, number],
    h: number,
    colors: { floor: string; wall: string; roof: string },
  ) {
    const wall = (x: number, y: number, z: number, sx: number, sy: number, sz: number, c: string) => {
      b.box(c, x, y, z, sx, sy, sz)
      this.phys.box(door.x + x, UP + y, door.z + z, sx / 2, sy / 2, sz / 2)
    }
    wall(0, -0.25, 0, w, 0.5, d, colors.floor)
    wall(0, h + 0.1, 0, w, 0.2, d, colors.roof)
    for (const s of [-1, 1]) {
      wall(s * (w / 2 + 0.1), h / 2, 0, 0.2, h, d, colors.wall)
      wall(0, h / 2, s * (d / 2 + 0.1), w + 0.4, h, 0.2, colors.wall)
    }
    b.box('#2b2320', 0, 1.1, d / 2 - 0.02, 1.9, 2.2, 0.06)
    b.box('#e9d9b4', 0, 1.15, d / 2 - 0.06, 1.6, 1.9, 0.03)
    for (const x of [-0.8, 0, 0.8]) b.box('#2b2320', x, 1.15, d / 2 - 0.09, 0.05, 1.9, 0.03)
  }

  private solid(door: Room['door'], x: number, y: number, z: number, w: number, h: number, d: number) {
    this.phys.box(door.x + x, UP + y, door.z + z, w / 2, h / 2, d / 2)
  }

  private person(door: Room['door'], x: number, z: number, yaw: number, seat?: Seat) {
    const h = new Human(randomLook())
    h.pos.set(door.x + x, UP, door.z + z)
    h.prev.copy(h.pos)
    h.yaw = h.prevYaw = yaw
    if (seat) {
      h.seat = seat
      h.sit = 1
    }
    return h
  }

  private ramen(): Room {
    const door = this.front('ramen', 0, 1, 'らーめん 波止場 RAMEN', '#9d2b22', '#fdf0d0')
    const size: [number, number] = [9, 7]
    const b = new Batch()
    const group = new THREE.Group()
    this.shell(b, door, size, 3, { floor: '#5d4636', wall: '#c9b58f', roof: '#4a382c' })
    b.box('#6b4630', 0, 0.55, -3.46, 9, 1.1, 0.06)
    for (const s of [-1, 1]) b.box('#6b4630', s * 4.47, 0.55, 0, 0.06, 1.1, 7)

    b.box('#54372a', 0, 0.48, -0.95, 7.4, 0.96, 0.5)
    b.box('#b98a5a', 0, 1.0, -0.85, 7.6, 0.08, 0.8)
    this.solid(door, 0, 0.5, -0.9, 7.6, 1, 0.8)
    const seats = [-2.8, -1.4, 0, 1.4, 2.8]
    for (const x of seats) {
      b.cyl('#a8342a', x, 0.62, 0, 0.2, 0.2, 0.1, 14)
      b.cyl('#8d9294', x, 0.3, 0, 0.04, 0.04, 0.6, 8)
      b.cyl('#8d9294', x, 0.03, 0, 0.18, 0.2, 0.05, 14)
    }
    const bowl = (x: number, z: number) => {
      b.cyl('#9d2b22', x, 1.09, z, 0.15, 0.08, 0.1, 16)
      b.cyl('#d9a04e', x, 1.135, z, 0.135, 0.135, 0.015, 16)
      b.cyl('#f4ead2', x + 0.05, 1.15, z, 0.035, 0.035, 0.02, 8)
      b.box('#3f6b3a', x - 0.06, 1.15, z + 0.02, 0.05, 0.02, 0.05)
    }
    for (const x of [-2.8, -1.4, 2.8]) bowl(x, -0.72)
    for (const x of [-2.1, 0.7, 2.1]) {
      b.cyl('#3a2a22', x, 1.13, -1.05, 0.04, 0.05, 0.18, 8)
      b.box('#d9c08a', x + 0.16, 1.1, -1.05, 0.09, 0.14, 0.09)
    }
    b.box('#9aa2a4', 0, 0.45, -3.1, 7.6, 0.9, 0.7)
    for (const x of [-2.2, -1.2, 1.9]) {
      b.cyl('#c3c9ca', x, 1.13, -3.1, 0.34, 0.32, 0.46, 18)
      b.cyl('#e8d9a8', x, 1.34, -3.1, 0.31, 0.31, 0.03, 18)
    }
    b.box('#6b4630', 0, 1.95, -3.3, 7.4, 0.05, 0.35)
    for (let i = 0; i < 16; i++)
      b.cyl(i % 3 ? '#e9e2d0' : '#2a5f86', -3.4 + i * 0.45, 2.05, -3.28, 0.13, 0.07, 0.15, 12)
    this.solid(door, 0, 0.6, -3.1, 7.6, 1.2, 0.7)
    for (const x of [3.7]) {
      b.box('#b98a5a', x, 0.74, 2, 1.1, 0.06, 1.1)
      b.box('#54372a', x, 0.37, 2, 0.14, 0.74, 0.14)
      this.solid(door, x, 0.4, 2, 1.1, 0.8, 1.1)
    }
    group.add(new THREE.Mesh(b.geometry(), this.wood))

    const red = glowing('#e8401c', 0.9)
    for (const x of [-3, -1, 1, 3]) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10).scale(1, 1.25, 1), red)
      l.position.set(x, 2.5, -0.5)
      group.add(l)
    }
    ;['醤油ラーメン ¥60', '味噌ラーメン ¥60', '餃子 ¥30', 'ビール ¥40'].forEach((t, i) => {
      const m = board(t, 1.5, 0.42, '#f2e6c8', '#3a1d15')
      m.position.set(-2.7 + i * 1.8, 2.55, -3.36)
      group.add(m)
    })
    const cook = this.person(door, 0.4, -2.1, 0)
    cook.look = { ...cook.look, top: '#f1eee4', legs: '#2a3038', wear: PIECE.crop, sleeves: false, shorts: false }
    const eat = () => {
      const g = this.game
      g.player.health = 100
      g.audio.chime()
      g.hud.toast('Shoyu ramen, extra egg', 'Good as new.', 3)
    }
    return {
      id: 'ramen',
      name: 'Hatoba Ramen',
      door,
      size,
      group,
      people: [
        cook,
        ...[-2.8, -1.4, 2.8].map((x) => this.person(door, x, 0, Math.PI, STOOL)),
        this.person(door, 3.2, 0.9, 0.4),
      ],
      spots: [0, 1.4].map((x) => ({ x, z: 0.3, r: 0.9, text: 'Eat a bowl of ramen', cost: 60, go: eat })),
      glow: ['#ffd49a', 16],
    }
  }

  private arcade(): Room {
    const door = this.front('arcade', 1, 0, 'ゲーム TODOKE ARCADE', '#1b2450', '#7ff0e0')
    const size: [number, number] = [12, 9]
    const b = new Batch()
    const group = new THREE.Group()
    this.shell(b, door, size, 3.2, { floor: '#2d2f45', wall: '#31365a', roof: '#1b1d2c' })
    const maps = screens()
    const tops = ['#5fe3d0', '#ffb23e', '#ff6f59', '#a7e35f'].map((c) => glowing(c, 1.1))
    const cabinet = (x: number, z: number, yaw: number, k: number) => {
      const s = Math.sin(yaw)
      const c = Math.cos(yaw)
      const at = (f: number): [number, number] => [x + s * f, z + c * f]
      const body = ['#22304f', '#5a2340', '#26433f', '#4a3420'][k % 4]
      const [ax, az] = at(0.08)
      b.box(body, ax, 0.48, az, 0.72, 0.96, 0.72, yaw)
      const [bx, bz] = at(-0.13)
      b.box(body, bx, 1.35, bz, 0.72, 0.8, 0.3, yaw)
      b.box(body, ...([at(-0.05)[0], 1.85, at(-0.05)[1]] as const), 0.72, 0.24, 0.46, yaw)
      const [dx, dz] = at(0.3)
      b.cyl('#d9382c', dx - c * 0.16, 1.02, dz + s * 0.16, 0.035, 0.035, 0.12, 8)
      for (const o of [0.06, 0.17]) b.cyl('#ffd34d', dx + c * o, 0.98, dz - s * o, 0.03, 0.03, 0.03, 8)
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.58), maps[k % 4])
      screen.position.set(at(0.035)[0], 1.37, at(0.035)[1])
      screen.rotation.y = yaw
      const top = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.17), tops[(k + 1) % 4])
      top.position.set(at(0.185)[0], 1.85, at(0.185)[1])
      top.rotation.y = yaw
      group.add(screen, top)
      this.solid(door, x, 1, z, 0.74, 2, 0.74)
    }
    for (const [i, x] of [-4.8, -3.7, -2.6, 2.6, 3.7, 4.8].entries()) cabinet(x, -4, 0, i)
    for (const [i, z] of [-1.6, -0.5, 0.6, 1.7].entries()) {
      cabinet(-5.5, z, Math.PI / 2, i + 1)
      cabinet(5.5, z, -Math.PI / 2, i + 2)
    }
    for (const [i, x] of [-2.6, -1.5, 1.5, 2.6].entries()) cabinet(x, 0.6, 0, i + 3)

    b.box('#1b2450', 0, 0.5, -3.95, 1.5, 1, 0.9)
    b.box('#1b2450', 0, 1.7, -4.2, 1.5, 1.5, 0.45)
    b.cyl('#d9382c', -0.3, 1.08, -3.66, 0.045, 0.045, 0.16, 10)
    for (const x of [0.1, 0.25, 0.4]) b.cyl('#ffd34d', x, 1.02, -3.66, 0.045, 0.045, 0.04, 10)
    this.solid(door, 0, 1.2, -4, 1.5, 2.4, 0.95)
    const big = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), maps[0])
    big.position.set(0, 1.72, -3.96)
    const title = board('届け！TODOKE', 1.9, 0.42, '#10163a', '#ffd34d')
    title.position.set(0, 2.72, -4.1)
    group.add(big, title)
    const mesh = new THREE.Mesh(b.geometry(), this.wood)
    group.add(mesh)
    for (const [x, c] of [
      [-3.6, '#ff5f9a'],
      [0, '#5fe3d0'],
      [3.6, '#ff5f9a'],
    ] as const) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 8), glowing(c, 1.5))
      t.position.set(x, 3.12, 0)
      group.add(t)
    }
    return {
      id: 'arcade',
      name: 'the arcade',
      door,
      size,
      group,
      people: [
        this.person(door, -3.7, -3.15, Math.PI),
        this.person(door, 4.7, -0.5, Math.PI / 2),
        this.person(door, 1.5, 1.4, Math.PI),
        this.person(door, -4.7, 1.7, -Math.PI / 2),
      ],
      spots: [{ x: 0, z: -2.9, r: 1.2, text: 'Play Todoke', cost: 10, go: () => this.onPlay() }],
      glow: ['#b9b4ff', 20],
    }
  }
}
