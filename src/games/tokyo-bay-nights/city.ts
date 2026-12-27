import * as THREE from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  float,
  floor,
  fract,
  hash,
  mix,
  mx_noise_float,
  normalWorld,
  normalize,
  positionView,
  positionWorld,
  reflector,
  select,
  smoothstep,
  step,
  texture,
  time,
  vec2,
  vec3,
} from 'three/tsl'
import {
  BLOCKS,
  CURB,
  HALF,
  ISLAND,
  LAYER,
  Physics,
  RAPIER,
  ROAD_HALF,
  blockAt,
  groundY,
  groups,
  nodeAt,
  seeded,
} from './core'
import { Batch, tint } from './geo'
import { uNight, uWet } from './environment'
import { TRACK_Z } from './rail'

export type District = 'neon' | 'homes' | 'harbor' | 'beach' | 'shrine' | 'special'
export interface MapRect {
  x: number
  z: number
  w: number
  d: number
  color: string
}

export const PLACES = {
  garage: { x: -200, z: 216, label: 'Kuroda Motors' },
  spray: { x: 120, z: 216, label: 'Second Coat body shop' },
  shop: { x: -40, z: -184, label: 'Nagi Outfitters' },
  hospital: { x: -120, z: -184, label: 'Port Hospital' },
  police: { x: 200, z: -184, label: 'Police headquarters' },
  yard: { x: 280, z: -40, label: 'Kita container yard' },
  shrine: { x: -40, z: 40, label: 'Hilltop shrine' },
  pier: { x: -455, z: 0, label: 'Long pier' },
  wheel: { x: -372, z: 120, label: 'Harbor wheel' },
  lighthouse: { x: -385, z: -335, label: 'Lighthouse' },
  tune: { x: -223, z: 211, label: 'Tuning bay' },
  race: { x: 62, z: 498, label: 'Bay Loop start line' },
  ramp: { x: -14, z: 352, label: 'Expressway entrance' },
  ramp2: { x: -330, z: -360, label: 'Expressway entrance' },
  kaigan: { x: -280, z: 284, label: 'Kaigan station' },
  minato: { x: 120, z: 284, label: 'Minato station' },
}
const SPECIAL: Record<string, { sign: number; wall: string; h: number }> = {
  '1,6': { sign: 0, wall: '#b9b2a2', h: 9 },
  '5,6': { sign: 1, wall: '#7da7a4', h: 8 },
  '3,1': { sign: 2, wall: '#a5563f', h: 9 },
  '2,1': { sign: 3, wall: '#dfe3df', h: 24 },
  '6,1': { sign: 4, wall: '#9aa6ad', h: 20 },
}

export const districtAt = (bx: number, bz: number): District => {
  if (SPECIAL[`${bx},${bz}`]) return 'special'
  if (bz === 4 && (bx === 3 || bx === 4)) return 'shrine'
  if (bx === 0) return 'beach'
  if (bx >= 6) return 'harbor'
  if (bx >= 2 && bx <= 5 && bz >= 2 && bz <= 5) return 'neon'
  return 'homes'
}

const VERTICAL = [
  'ラーメン',
  '居酒屋',
  'カラオケ',
  '喫茶かもめ',
  '焼鳥',
  '薬局',
  'ホテル凪',
  '古本',
  '寿司',
  'ゲーム',
  '歯科',
  '酒場',
  'サウナ',
  '花屋',
  '占い',
  '時計店',
]
const HORIZONTAL = [
  'くろだモータース',
  '塗装 SECOND COAT',
  'なぎ用品店',
  '港湾病院',
  'みなと警察署',
  'KAMOME MART',
  '北埠頭倉庫',
  'みなと軒',
]
const SIGN_BG = ['#c8382b', '#f3efe2', '#136f78', '#f0b429', '#e9e4d6', '#1d2f4d', '#d9572f', '#2f6b46']
const SIGN_FG = ['#fff6e5', '#b3261c', '#eafcf7', '#2a1c08', '#19324f', '#ffd873', '#fffaf0', '#f4ffe8']

function signAtlas() {
  const c = document.createElement('canvas')
  c.width = c.height = 1024
  const g = c.getContext('2d')!
  const font = (px: number) => `800 ${px}px "Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic",Meiryo,sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  VERTICAL.forEach((s, i) => {
    const x = (i % 8) * 128
    const y = Math.floor(i / 8) * 256
    g.fillStyle = SIGN_BG[i % 8]
    g.fillRect(x, y, 128, 256)
    g.strokeStyle = g.fillStyle = SIGN_FG[i % 8]
    g.lineWidth = 5
    g.strokeRect(x + 7, y + 7, 114, 242)
    const chars = [...s]
    const size = Math.min(92, 224 / chars.length)
    g.font = font(size)
    chars.forEach((ch, k) => {
      const cy = y + 128 + (k - (chars.length - 1) / 2) * size
      if (ch === 'ー') {
        g.save()
        g.translate(x + 64, cy)
        g.rotate(Math.PI / 2)
        g.fillText(ch, 0, 0)
        g.restore()
      } else g.fillText(ch, x + 64, cy)
    })
  })
  HORIZONTAL.forEach((s, i) => {
    const x = (i % 2) * 512
    const y = 512 + Math.floor(i / 2) * 128
    g.fillStyle = SIGN_BG[(i + 1) % 8]
    g.fillRect(x, y, 512, 128)
    g.fillStyle = SIGN_FG[(i + 1) % 8]
    g.font = font(Math.min(76, 470 / (s.length * 0.8)))
    g.fillText(s, x + 256, y + 66, 480)
  })
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function facade(kind: 0 | 1 | 2) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 })
  const p: any = positionWorld
  const n: any = normalWorld
  const side: any = select(n.x.abs().greaterThan(0.5), p.z, p.x)
  const [cw, ch] = [
    [1.9, 3.5],
    [3.4, 3.1],
    [2.7, 3.3],
  ][kind]
  const cell: any = vec2(side.div(cw), p.y.sub(CURB).div(ch))
  const id: any = floor(cell)
  const f: any = fract(cell)
  const wall: any = step(n.y.abs(), 0.5)
  const box = (x0: number, x1: number, y0: number, y1: number): any =>
    step(x0, f.x).mul(step(f.x, x1)).mul(step(y0, f.y)).mul(step(f.y, y1))
  const pane = [box(0.06, 0.94, 0.12, 0.94), box(0.16, 0.84, 0.34, 0.86), box(0.1, 0.9, 0.26, 0.82)][kind]
  const far: any = smoothstep(170, 420, positionView.z.negate())
  const ground: any = step(p.y, 3.7)
  const shop: any = step(0.05, fract(side.div(4.5)))
    .mul(step(0.5, p.y))
    .mul(step(p.y, 3))
  const win: any = mix(mix(pane, float(0.5), far), shop, ground.mul(kind === 1 ? 0 : 1)).mul(wall)
  const seed: any = id.x
    .add(4000)
    .mul(37)
    .add(id.y.mul(1511))
    .add(floor(p.x.mul(0.05)).add(50).mul(n.x.abs()).mul(701))
  const r: any = hash(seed)
  const lit: any = step(r, [0.32, 0.4, 0.5][kind])
  const lamp: any = mix(vec3(1, 0.68, 0.34), vec3(0.72, 0.9, 1), step(0.72, hash(seed.add(77))))
  const glass = vec3(0.1, 0.15, 0.19).add(hash(seed.add(9)).mul(0.07))
  const band: any =
    kind === 1 ? mix(float(1), float(0.72), step(f.y, 0.26).mul(step(0.18, f.y)).mul(float(1).sub(far))) : float(1)
  m.colorNode = mix(vec3(band), glass, win) as any
  m.roughnessNode = mix(float(0.88), float(0.16), win) as any
  m.metalnessNode = win.mul(0.55)
  const item: any = vec2(floor(side.mul(2.6)), floor(p.y.mul(2.4)))
  const goods: any = hash(item.x.add(4000).mul(911).add(item.y.mul(37)))
  const shelf: any = step(p.y, 2.35)
    .mul(step(0.18, fract(p.y.mul(2.4))))
    .mul(step(0.12, fract(side.mul(2.6))))
    .mul(float(1).sub(far))
  const ware: any = mix(
    vec3(0.75, 0.2, 0.12),
    mix(vec3(0.1, 0.42, 0.45), vec3(0.85, 0.66, 0.3), step(0.66, goods)),
    step(0.33, goods),
  )
  const inside: any = mix(lamp.mul(0.95), ware.mul(0.55), shelf.mul(0.8)).mul(mix(float(0.55), float(1.1), p.y.div(3)))
  const room: any = lamp
    .mul(lit)
    .mul(mix(float(0.35), float(0.85), f.y))
    .mul(mix(float(0.45), float(1), hash(seed.add(31))))
  const shopId: any = floor(side.div(4.5))
    .add(3000)
    .mul(53)
    .add(floor(p.x.add(p.z).div(40)).add(90).mul(977))
  const open: any = mix(float(0.03), mix(float(0.45), float(0.95), hash(shopId.add(5))), step(0.3, hash(shopId)))
  const street = ground.mul(kind === 1 ? 0 : 1)
  m.emissiveNode = mix(room, inside.mul(open), street)
    .mul(win)
    .mul(uNight)
    .mul(mix(float(1), float(0.45), far)) as any
  return m
}

interface Box {
  x: number
  y: number
  z: number
  w: number
  h: number
  d: number
  c: string
}

export const VCOL = () => new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8 })

const BREAKABLES = {
  lamp: { r: 0.25, half: [0.12, 3, 0.12], mass: 60 },
  vending: { r: 0.8, half: [0.55, 0.95, 0.4], mass: 90 },
  bin: { r: 0.45, half: [0.32, 0.5, 0.32], mass: 14 },
  cone: { r: 0.35, half: [0.2, 0.35, 0.2], mass: 5 },
  crate: { r: 0.7, half: [0.5, 0.5, 0.5], mass: 25 },
} as const
type BreakKind = keyof typeof BREAKABLES

interface Prop {
  kind: BreakKind
  i: number
  x: number
  y: number
  z: number
  yaw: number
  body?: RAPIER.RigidBody
}

const M = new THREE.Matrix4()
const Q = new THREE.Quaternion()
const V = new THREE.Vector3()
const S = new THREE.Vector3(1, 1, 1)
const UP = new THREE.Vector3(0, 1, 0)
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0)

export class City {
  map: MapRect[] = []
  parking: { x: number; z: number; yaw: number }[] = []
  collectibles: [number, number][] = []
  ramps: { x: number; z: number; yaw: number }[] = []
  private boxes: Box[][] = [[], [], []]
  private solid = new Batch()
  private signs: THREE.BufferGeometry[] = []
  private trees: { kind: 0 | 1 | 2; x: number; z: number; s: number; yaw: number }[] = []
  private props: Prop[] = []
  private grid = new Map<number, Prop[]>()
  private live: Prop[] = []
  private propMesh = {} as Record<BreakKind, THREE.InstancedMesh>
  private lampGlow!: THREE.InstancedMesh
  private lampHead!: THREE.InstancedMesh
  private bulbs!: THREE.InstancedMesh
  private bulbInfo: { i: number; j: number; axis: 0 | 1; color: number }[] = []
  private phaseKey = ''
  private wires: number[] = []
  private wheel = new THREE.Group()
  private beam!: THREE.Mesh
  private clock = 0
  asphalt!: THREE.MeshStandardNodeMaterial
  private ground!: THREE.Mesh
  private mirror?: THREE.MeshStandardNodeMaterial
  private rnd = seeded(77012)

  constructor(
    private scene: THREE.Scene,
    private phys: Physics,
  ) {
    this.terrain()
    for (let bx = 0; bx < BLOCKS; bx++) for (let bz = 0; bz < BLOCKS; bz++) this.block(bx, bz)
    this.roads()
    this.shore()
    this.stunts()
    this.finish()
  }

  private mesh(g: THREE.BufferGeometry, m: THREE.Material, cast = true, receive = true) {
    const o = new THREE.Mesh(g, m)
    o.castShadow = cast
    o.receiveShadow = receive
    this.scene.add(o)
    return o
  }

  private building(kind: 0 | 1 | 2, x: number, z: number, w: number, h: number, d: number, c: string, y = CURB) {
    this.boxes[kind].push({ x, y: y + h / 2, z, w, h, d, c })
    this.phys.box(x, y + h / 2, z, w / 2, h / 2, d / 2)
    if (y < 1) this.map.push({ x, z, w, d, color: '#8d9aa0' })
  }

  private sign(cell: number, wide: boolean, x: number, y: number, z: number, w: number, h: number, yaw: number) {
    const [u, v, du, dv] = wide
      ? [(cell % 2) * 0.5, 0.375 - Math.floor(cell / 2) * 0.125, 0.5, 0.125]
      : [(cell % 8) / 8, 0.75 - Math.floor(cell / 8) * 0.25, 0.125, 0.25]
    for (const turn of wide ? [0] : [0, Math.PI]) {
      const g = new THREE.PlaneGeometry(w, h)
      const uv = g.attributes.uv
      for (let i = 0; i < 4; i++) uv.setXY(i, u + uv.getX(i) * du, v + uv.getY(i) * dv)
      g.translate(0, 0, 0.14)
        .rotateY(yaw + turn)
        .translate(x, y, z)
      this.signs.push(g)
    }
    this.solid.box('#22272a', x, y, z, w + 0.15, h + 0.15, 0.22, yaw)
  }

  private terrain() {
    const I = ISLAND
    const k = I.skirt
    const top = [
      [I.x0, I.z0],
      [I.x1, I.z0],
      [I.x1, I.z1],
      [I.x0, I.z1],
    ]
    const bot = [
      [I.x0 - k, I.z0 - k],
      [I.x1 + k, I.z0 - k],
      [I.x1 + k, I.z1 + k],
      [I.x0 - k, I.z1 + k],
    ]
    const pts = new Float32Array([...top.flatMap(([x, z]) => [x, 0, z]), ...bot.flatMap(([x, z]) => [x, -I.depth, z])])
    // One hull this wide is too imprecise for the character controller, which sticks to it. Boxes carry the flat top and
    // the four slopes; the hull sits just below them and only shows at the corners.
    const hull = RAPIER.ColliderDesc.convexHull(pts)!
    this.phys.world.createCollider(
      hull.setTranslation(0, -0.1, 0).setCollisionGroups(groups(LAYER.WORLD, 0xffff)).setFriction(0.4),
    )
    const cx = (I.x0 + I.x1) / 2
    const cz = (I.z0 + I.z1) / 2
    const hx = (I.x1 - I.x0) / 2
    const hz = (I.z1 - I.z0) / 2
    const TILES = 10
    for (let i = 0; i < TILES; i++)
      for (let j = 0; j < TILES; j++)
        this.phys.box(
          I.x0 + ((i + 0.5) * 2 * hx) / TILES,
          -1,
          I.z0 + ((j + 0.5) * 2 * hz) / TILES,
          hx / TILES,
          1,
          hz / TILES,
        )
    const tilt = Math.atan2(I.depth, k)
    const run = Math.hypot(I.depth, k) / 2
    for (const [nx, nz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(nz, 0, -nx), tilt)
      const at = new THREE.Vector3(nx * run, -1, nz * run).applyQuaternion(q)
      this.phys.world.createCollider(
        RAPIER.ColliderDesc.cuboid(nx ? run : hx, 1, nz ? run : hz)
          .setTranslation(cx + nx * hx + at.x, at.y, cz + nz * hz + at.z)
          .setRotation(q)
          .setCollisionGroups(groups(LAYER.WORLD, 0xffff))
          .setFriction(0.4),
      )
    }
    this.phys.box(0, -I.depth - 1, 0, 700, 1, 700)

    const g = new THREE.BufferGeometry()
    const idx = [0, 3, 2, 0, 2, 1]
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      idx.push(i, j, j + 4, i, j + 4, i + 4)
    }
    g.setAttribute('position', new THREE.BufferAttribute(pts, 3))
    g.setIndex(idx)
    const flat = g.toNonIndexed()
    flat.computeVertexNormals()
    this.mesh(flat, new THREE.MeshStandardNodeMaterial({ color: '#c9b68c', roughness: 1 }), false).position.y = -0.35

    this.asphalt = this.tarmac(false)
    const size = HALF * 2 + ROAD_HALF * 2
    const plane = this.mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), this.asphalt, false)
    plane.position.y = 0.015
    this.ground = plane
    this.solid.box('#c9b68c', -369, -0.2, 0, 82, 0.4, 744)
    this.solid.box('#8f9490', 350, -0.2, 0, 44, 0.4, 744)
    for (const z of [-350, 350]) this.solid.box('#6d7f57', 0, -0.2, z, 656, 0.4, 44)
  }

  private tarmac(mirrored: boolean) {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92 })
    const p: any = positionWorld.xz
    const speck: any = floor(p.mul(4)).add(9000)
    const pool: any = smoothstep(-0.25, 0.35, (mx_noise_float as any)(vec3(p.mul(0.13), 0)))
    const film: any = uWet.mul(mix(float(0.45), float(1), pool))
    m.colorNode = vec3(0.052, 0.056, 0.062)
      .add(hash(speck.x.mul(3001).add(speck.y)).mul(0.008))
      .mul(mix(float(1), float(1.5), uNight))
      .mul(mix(float(1), float(0.5), film)) as any
    m.roughnessNode = mix(mix(float(0.92), float(0.5), uNight), float(0.16), film) as any
    if (mirrored) {
      const r: any = (reflector as any)({ resolutionScale: 0.4 })
      r.target.rotateX(-Math.PI / 2)
      r.target.position.y = 0.015
      this.scene.add(r.target)
      const ripple: any = (mx_noise_float as any)(vec3(p.mul(1.7), time.mul(1.4))).mul(0.004)
      r.uvNode = r.uvNode.add(vec2(ripple, ripple.mul(2)))
      const view: any = normalize(cameraPosition.sub(positionWorld))
      const fres: any = float(1).sub(view.y.clamp(0, 1)).pow(3).mul(0.5).add(0.05)
      m.emissiveNode = r.rgb.min(vec3(2.5)).mul(film).mul(fres)
    }
    return m
  }

  /** Swaps the streets to a mirror finish while they are wet. It draws the city twice, so weak devices skip it. */
  wet(on: boolean) {
    if (on) this.mirror ??= this.tarmac(true)
    this.ground.material = on ? this.mirror! : this.asphalt
  }

  private block(bx: number, bz: number) {
    const cx = blockAt(bx)
    const cz = blockAt(bz)
    const kind = districtAt(bx, bz)
    const r = this.rnd
    this.phys.box(cx, CURB / 2 - 0.5, cz, 32, CURB / 2 + 0.5, 32)
    this.solid.box('#9b9c97', cx, CURB / 2, cz, 64, CURB, 64)
    const floorColor = {
      neon: '#77797a',
      homes: '#75845b',
      harbor: '#84827a',
      beach: '#a79c86',
      shrine: '#5f7a4a',
      special: '#6f7273',
    }[kind]
    this.solid.box(floorColor, cx, CURB + 0.01, cz, 55, 0.03, 55)
    if (kind === 'homes' || kind === 'shrine') this.map.push({ x: cx, z: cz, w: 56, d: 56, color: '#7f9a6d' })

    for (const [dx, dz] of [
      [0, -30.6],
      [30.6, 0],
      [0, 30.6],
      [-30.6, 0],
    ]) {
      const rail = cz === TRACK_Z && bx < 6 && dx ? 10 : 0
      this.prop('lamp', cx + dx, cz + dz + rail, Math.atan2(dx, dz))
      if (r() < 0.5) this.prop('bin', cx + dx + (dz ? 6 : 0), cz + dz + (dx ? 6 : 0), 0)
    }
    if (kind === 'neon') this.neon(cx, cz)
    if (kind === 'homes') this.homes(cx, cz)
    if (kind === 'harbor') this.harbor(cx, cz, bz === 3 && bx === 7 ? 0 : 0.15 + r() * 0.85)
    if (kind === 'beach') this.beachfront(cx, cz)
    if (kind === 'shrine') bx === 3 ? this.shrine(cx, cz) : this.garden(cx, cz)
    if (kind === 'special') this.landmark(cx, cz, SPECIAL[`${bx},${bz}`])

    for (const [px, pz, yaw] of [
      [0, 33.4, Math.PI / 2],
      [0, -33.4, -Math.PI / 2],
      [33.4, 0, Math.PI],
      [-33.4, 0, 0],
    ])
      for (const o of [-14, 14])
        if (r() < 0.22) this.parking.push({ x: cx + px + (px ? 0 : o), z: cz + pz + (pz ? 0 : o), yaw: yaw })
  }

  private neon(cx: number, cz: number) {
    const r = this.rnd
    const core = 1 - Math.min(1, Math.hypot(cx, cz) / 210)
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = cx + sx * 14.8
        const z = cz + sz * 14.8
        const tower = r() < 0.2 + core * 0.55
        if (tower) {
          const h = 34 + core * 48 + r() * 26
          const c = ['#a9b9bf', '#8ba3ad', '#c3c5bf', '#7f8f95'][Math.floor(r() * 4)]
          this.building(2, x, z, 26, 8, 26, '#b7b0a3')
          this.building(0, x, z, 20, h, 20, c, CURB + 8)
          this.solid.box('#596064', x, h + 9.6, z, 9, 3, 7)
          this.solid.cyl('#c0392b', x, h + 15, z, 0.12, 0.2, 9, 5)
        } else
          for (const k of [-1, 1]) {
            const h = 13 + r() * 19
            const c = ['#cfc6b4', '#b58a6e', '#8f9c9a', '#d8d5ca', '#7d6d68', '#a9b0a0'][Math.floor(r() * 6)]
            this.building(2, x, z + k * 6.6, 26, h, 12.6, c)
            for (let a = 0; a < 3; a++)
              this.solid.box('#a5aaa8', x + (r() - 0.5) * 18, h + 0.9, z + k * 6.6 + (r() - 0.5) * 7, 2, 1.4, 1.5)
            if (r() < 0.4) this.solid.cyl('#8e8371', x + 6, h + 2.2, z + k * 6.6, 1.5, 1.5, 3, 10)
          }
        for (const off of [-9, -3, 4, 10]) {
          if (r() < 0.78) this.sign(Math.floor(r() * 16), false, x + sx * 14, 6.5 + r() * 4, z + off, 1.9, 4.6, 0)
          if (r() < 0.78)
            this.sign(Math.floor(r() * 16), false, x + off, 6.5 + r() * 4, z + sz * 14, 1.9, 4.6, Math.PI / 2)
          const aw = ['#b3392c', '#1f6b73', '#d7a02f', '#e8e2d2'][Math.floor(r() * 4)]
          this.solid.box(aw, x + sx * 13.7, 3.6, z + off, 1.5, 0.14, 4.6)
          this.solid.box(aw, x + off, 3.6, z + sz * 13.7, 4.6, 0.14, 1.5)
        }
        if (r() < 0.7) this.prop('vending', x + sx * 13.7, z + 1, sx > 0 ? Math.PI / 2 : -Math.PI / 2)
        if (r() < 0.5) this.prop('vending', x + 1, z + sz * 13.7, sz > 0 ? 0 : Math.PI)
      }
    if (r() < 0.45) this.collectibles.push([cx, cz])
  }

  private homes(cx: number, cz: number) {
    const r = this.rnd
    const roofs = ['#3f4a52', '#4e5a5e', '#5b4a44', '#2f4650']
    const walls = ['#e2d8c3', '#cfc7b6', '#b9a68b', '#d9d6cd', '#a98f73']
    if (r() < 0.24) {
      this.building(1, cx, cz - 13, 50, 14 + Math.floor(r() * 3) * 3.1, 13, '#d6d0c2')
      this.konbini(cx, cz + 14)
    } else
      for (const sz of [-1, 1])
        for (const ox of [-18, 0, 18]) {
          const x = cx + ox
          const z = cz + sz * 15
          const w = 12 + r() * 2
          const two = r() < 0.65
          const h = two ? 6 : 3.4
          const wall = walls[Math.floor(r() * walls.length)]
          const roof = roofs[Math.floor(r() * roofs.length)]
          const y = CURB
          this.phys.box(x, y + h / 2 + 0.6, z, w / 2, h / 2 + 0.6, 5)
          this.map.push({ x, z, w, d: 10, color: '#a99e8d' })
          this.solid.box(wall, x, y + h / 2, z, w, h, 10)
          this.solid.gable(roof, x, y + h, z, w + 1.6, 2.6, 12)
          this.solid.box(roof, x, y + h + 2.55, z, w + 1.8, 0.3, 0.5)
          if (two) this.solid.box(roof, x, y + 3.1, z + sz * 5.5, w + 1, 0.22, 1.8)
          for (const wx of [-3.4, 3.4]) {
            this.solid.box('#33291f', x + wx, y + 1.7, z + sz * 5.02, 2.7, 1.9, 0.1)
            this.solid.box('#efe7d0', x + wx, y + 1.7, z + sz * 5.06, 2.4, 1.6, 0.1)
            if (two) this.solid.box('#27333a', x + wx, y + 4.7, z + sz * 5.04, 2.2, 1.3, 0.1)
          }
          this.solid.box('#5a3d2a', x, y + 1.15, z + sz * 5.05, 1.5, 2.3, 0.12)
          this.solid.box('#b7b2a4', x - w / 4 - 1.2, y + 0.6, z + sz * 10.6, w / 2 - 0.6, 1.2, 0.25)
          this.solid.box('#b7b2a4', x + w / 4 + 1.2, y + 0.6, z + sz * 10.6, w / 2 - 0.6, 1.2, 0.25)
          if (r() < 0.6) this.tree(r() < 0.4 ? 0 : 1, x + 8.6, z + sz * 8, 0.6 + r() * 0.3)
        }
    this.poles(cx, cz)
    if (r() < 0.25) this.collectibles.push([cx, cz === TRACK_Z ? cz - 6 : cz])
  }

  private konbini(x: number, z: number) {
    this.building(2, x, z, 22, 4.4, 12, '#eeeae0')
    this.solid.box('#e8642e', x, 3.95, z + 6.1, 22.2, 0.9, 0.2)
    this.solid.box('#1f7a74', x, 3.35, z + 6.1, 22.2, 0.3, 0.2)
    this.sign(5, true, x, 5.7, z + 5.8, 9, 2.1, 0)
    this.prop('vending', x - 8, z + 7.2, 0)
    this.prop('vending', x - 6.6, z + 7.2, 0)
    this.prop('bin', x + 7, z + 7, 0)
  }

  private poles(cx: number, cz: number) {
    for (const sz of [-1, 1]) {
      const z = cz + sz * 29
      let last: number[] | null = null
      for (const ox of [-28, 0, 28]) {
        const x = cx + ox + 1.5
        this.solid.cyl('#8c8a83', x, 4.7, z, 0.13, 0.2, 9.4, 6)
        this.solid.box('#77756f', x, 8.6, z, 0.14, 0.14, 2.2)
        this.solid.cyl('#a0a5a5', x + 0.4, 7.2, z, 0.32, 0.32, 0.9, 8)
        this.phys.box(x, 4.7, z, 0.18, 4.7, 0.18)
        if (last)
          for (const o of [-0.95, 0, 0.95])
            for (let s = 0; s < 6; s++) {
              const sag = (t: number) => 8.7 - Math.sin(t * Math.PI) * 0.9
              const px = last[0]
              this.wires.push(
                px + ((x - px) * s) / 6,
                sag(s / 6),
                z + o,
                px + ((x - px) * (s + 1)) / 6,
                sag((s + 1) / 6),
                z + o,
              )
            }
        last = [x]
      }
    }
  }

  private harbor(cx: number, cz: number, mode: number) {
    const r = this.rnd
    const colors = ['#b5482f', '#2c6d7a', '#d29a34', '#5c6f52', '#8a949a', '#7d3b34']
    const stack = (x: number, z: number, n: number) => {
      for (let k = 0; k < n; k++) {
        const c = colors[Math.floor(r() * colors.length)]
        this.solid.box(c, x, CURB + 1.3 + k * 2.62, z, 12.2, 2.55, 2.5)
        for (let e = -5; e <= 5; e += 2.5) this.solid.box('#1c1c1c', x + e, CURB + 1.3 + k * 2.62, z, 0.12, 2.3, 2.54)
      }
      this.phys.box(x, CURB + n * 1.31, z, 6.1, n * 1.31, 1.25)
      this.map.push({ x, z, w: 12.2, d: 2.6, color: '#a97f63' })
    }
    if (mode < 0.5) {
      for (const ox of [-17, 0, 17])
        for (const oz of [-21, -18, -6, -3, 9, 12, 22])
          if (r() < 0.7 && !(ox === 0 && Math.abs(oz) < 8)) stack(cx + ox, cz + oz, 1 + Math.floor(r() * 3))
      for (let i = 0; i < 5; i++) this.prop('crate', cx + (r() - 0.5) * 10, cz + 2 + r() * 4, r())
      if (mode > 0) this.collectibles.push([cx + 3, cz + 1])
    } else {
      this.phys.box(cx, 6, cz - 7, 25, 6, 15)
      this.map.push({ x: cx, z: cz - 7, w: 50, d: 30, color: '#8d9aa0' })
      this.solid.box('#8b9a9b', cx, 5.2, cz - 7, 50, 10, 30)
      this.solid.gable('#56666a', cx, 10.2, cz - 7, 51, 3.4, 31)
      for (const ox of [-15, 0, 15]) this.solid.box('#4b5a5e', cx + ox, 2.9, cz + 8.05, 8, 5.4, 0.2)
      this.sign(6, true, cx, 8, cz + 8.1, 14, 2.6, 0)
      for (let i = 0; i < 4; i++) this.prop('crate', cx + (r() - 0.5) * 40, cz + 12 + r() * 10, r())
      stack(cx - 16, cz + 22, 2)
    }
  }

  private beachfront(cx: number, cz: number) {
    const r = this.rnd
    const c = ['#e8c9ae', '#dfe0d2', '#b9d2cc', '#e6b7a0', '#ead9a6'][Math.floor(r() * 5)]
    this.building(1, cx + 6, cz - 13, 38, 12.4 + Math.floor(r() * 5) * 3.1, 18, c)
    if (r() < 0.5) this.building(1, cx + 6, cz + 14, 38, 9.3 + Math.floor(r() * 4) * 3.1, 16, '#d9d4c6')
    else {
      this.solid.box('#4fb0b5', cx + 6, CURB + 0.06, cz + 14, 20, 0.06, 9)
      this.solid.box('#e6e2d6', cx + 6, CURB + 0.03, cz + 14, 24, 0.06, 13)
    }
    this.sign(6 + 0, false, cx - 14, 8, cz - 13, 2, 5, 0)
    for (const oz of [-24, -8, 8, 24]) this.tree(2, cx - 23, cz + oz, 0.9 + r() * 0.3)
  }

  private torii(x: number, z: number, s: number, yaw = 0) {
    const b = new Batch()
    const red = '#c23b22'
    for (const o of [-2.2, 2.2]) {
      b.cyl(red, o, 2.6, 0, 0.24, 0.3, 5.2, 10)
      b.cyl('#2a2523', o, 0.25, 0, 0.36, 0.4, 0.5, 10)
    }
    b.box(red, 0, 4.1, 0, 5.4, 0.32, 0.26)
    b.box(red, 0, 5.2, 0, 6.6, 0.36, 0.42)
    b.box('#2a2523', 0, 5.48, 0, 7.2, 0.22, 0.6)
    b.box('#2a2523', 0, 4.65, 0, 0.5, 0.8, 0.2)
    const g = b.geometry().scale(s, s, s).rotateY(yaw).translate(x, CURB, z)
    this.solid.parts.push(g)
    for (const o of [-2.2, 2.2])
      this.phys.box(x + Math.cos(yaw) * o * s, 2 * s, z - Math.sin(yaw) * o * s, 0.3 * s, 2.6 * s, 0.3 * s)
  }

  private shrine(cx: number, cz: number) {
    const y = CURB
    this.torii(cx, cz + 27, 1.7)
    for (let i = 0; i < 6; i++) this.torii(cx, cz + 21 - i * 2.6, 0.95)
    this.solid.box('#b9b5a8', cx, y + 0.05, cz + 8, 4.5, 0.08, 42)
    this.solid.box('#8d8a80', cx, y + 0.4, cz - 15, 20, 0.8, 15)
    this.solid.box('#7a4a30', cx, y + 2.9, cz - 15, 14, 4.2, 9.5)
    this.solid.box('#efe5cc', cx, y + 2.8, cz - 10.2, 8, 3, 0.15)
    this.solid.box('#c23b22', cx, y + 5.1, cz - 15, 15, 0.4, 10.5)
    this.solid.gable('#35505a', cx, y + 5.3, cz - 15, 19, 4.4, 16)
    this.solid.box('#d2a13c', cx, y + 9.7, cz - 15, 19.5, 0.4, 0.7)
    for (const o of [-6, -2.2, 2.2, 6]) this.solid.cyl('#c23b22', cx + o, y + 3, cz - 9, 0.22, 0.22, 4.4, 8)
    this.phys.box(cx, y + 4, cz - 15, 10, 4, 7.5)
    this.map.push({ x: cx, z: cz - 15, w: 20, d: 15, color: '#a8503c' })
    for (const sx of [-1, 1])
      for (const oz of [-2, 6, 14]) {
        this.solid.cyl('#a7a498', cx + sx * 4.4, y + 0.8, cz + oz, 0.18, 0.26, 1.6, 6)
        this.solid.box('#f2d79a', cx + sx * 4.4, y + 1.85, cz + oz, 0.6, 0.55, 0.6)
        this.solid.add(new THREE.ConeGeometry(0.65, 0.5, 4), '#8c897e', cx + sx * 4.4, y + 2.35, cz + oz, 0.78)
        this.tree(0, cx + sx * (12 + this.rnd() * 3), cz + oz + 3, 1 + this.rnd() * 0.4)
        this.tree(1, cx + sx * 23, cz + oz * 1.8 - 10, 1 + this.rnd() * 0.4)
      }
    this.collectibles.push([cx, cz - 25])
  }

  private garden(cx: number, cz: number) {
    let w = 9
    const px = cx + 12
    const pz = cz - 12
    this.phys.box(px, 10, pz, 4.5, 10, 4.5)
    this.map.push({ x: px, z: pz, w: 10, d: 10, color: '#a8503c' })
    this.solid.box('#8d8a80', px, CURB + 0.4, pz, 12, 0.8, 12)
    for (let k = 0; k < 5; k++) {
      const y = CURB + 0.8 + k * 4
      this.solid.box('#efe5cc', px, y + 1.4, pz, w * 0.72, 2.8, w * 0.72)
      this.solid.box('#b5382a', px, y + 2.7, pz, w * 0.8, 0.35, w * 0.8)
      this.solid.add(new THREE.CylinderGeometry(w * 0.36, w * 0.92, 1.3, 4), '#33484f', px, y + 3.4, pz, Math.PI / 4)
      w *= 0.88
    }
    this.solid.cyl('#d2a13c', px, 24.5, pz, 0.08, 0.2, 6, 6)
    this.solid.cyl('#3f8790', cx - 9, CURB + 0.05, cz + 8, 11, 11, 0.06, 28)
    this.solid.box('#b5382a', cx - 9, CURB + 0.6, cz + 8, 2.6, 0.3, 24)
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      this.tree(i % 3 ? 0 : 1, cx - 4 + Math.cos(a) * 20, cz + 3 + Math.sin(a) * 20, 0.9 + this.rnd() * 0.5)
    }
    this.collectibles.push([cx + 12, cz - 22])
  }

  private landmark(cx: number, cz: number, s: { sign: number; wall: string; h: number }) {
    this.building(s.h > 15 ? 1 : 2, cx, cz - 16, 48, s.h, 20, s.wall)
    this.sign(s.sign, true, cx, Math.min(s.h - 1.6, 7.6), cz - 5.7, 15, 3.4, 0)
    this.solid.box('#4b5154', cx, CURB + 0.04, cz + 11, 50, 0.04, 30)
    for (const o of [-24, 24]) this.tree(1, cx + o, cz + 24, 0.6)
    if (s.sign < 2) for (const o of [-13, 13]) this.solid.box('#2c3437', cx + o, 2.4, cz - 5.9, 9, 4.4, 0.2)
  }

  private tree(kind: 0 | 1 | 2, x: number, z: number, s: number) {
    this.trees.push({ kind, x, z, s, yaw: this.rnd() * 6.3 })
    this.phys.box(x, 2, z, 0.25 * s, 2, 0.25 * s)
  }

  private prop(kind: BreakKind, x: number, z: number, yaw: number) {
    const p: Prop = { kind, i: this.props.filter((q) => q.kind === kind).length, x, y: groundY(x, z), z, yaw }
    this.props.push(p)
    const key = this.cellKey(x, z)
    const list = this.grid.get(key)
    list ? list.push(p) : this.grid.set(key, [p])
  }
  private cellKey = (x: number, z: number) => Math.floor((x + 600) / 20) * 1000 + Math.floor((z + 600) / 20)

  private roads() {
    const marks: [number, number, number, number, number][] = []
    for (let i = 0; i <= BLOCKS; i++)
      for (let j = 0; j <= BLOCKS; j++) {
        const x = nodeAt(i)
        const z = nodeAt(j)
        for (let s = -7; s <= 7; s += 1.4)
          for (const e of [-10, 10]) {
            if (i + Math.sign(e) >= 0 && i + Math.sign(e) <= BLOCKS) marks.push([x + e, z + s, 2.6, 0.6, 0])
            if (j + Math.sign(e) >= 0 && j + Math.sign(e) <= BLOCKS) marks.push([x + s, z + e, 0.6, 2.6, 0])
          }
        for (let k = 0; k < 9; k++) {
          const o = 16 + k * 6
          if (i < BLOCKS) marks.push([x + o, z, 2.6, 0.16, 0])
          if (j < BLOCKS) marks.push([x, z + o, 0.16, 2.6, 0])
        }
        for (const e of [-5.3, 5.3]) {
          if (i < BLOCKS) marks.push([x + 40, z + e, 52, 0.1, 0])
          if (j < BLOCKS) marks.push([x + e, z + 40, 0.1, 52, 0])
        }
        for (const [sx, sz, axis] of [
          [1, 1, 0],
          [-1, -1, 0],
          [1, -1, 1],
          [-1, 1, 1],
        ] as const) {
          this.solid.cyl('#5d6668', x + sx * 8.8, 2.9, z + sz * 8.8, 0.09, 0.12, 5.8, 6)
          const lx = axis ? x + sx * 8.8 : x + sx * 5.6
          const lz = axis ? z + sz * 5.6 : z + sz * 8.8
          this.solid.box(
            '#5d6668',
            (lx + x + sx * 8.8) / 2,
            5.6,
            (lz + z + sz * 8.8) / 2,
            axis ? 0.1 : 3.4,
            0.1,
            axis ? 3.4 : 0.1,
          )
          this.solid.box('#20282b', lx, 5.6, lz, axis ? 0.4 : 1.5, 0.55, axis ? 1.5 : 0.4)
          this.bulbInfo.push({ i, j, axis, color: -1 })
        }
      }
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    const mat = new THREE.MeshStandardNodeMaterial({ color: '#c9ccc4', roughness: 0.9 })
    const im = new THREE.InstancedMesh(g, mat, marks.length)
    marks.forEach(([x, z, w, d], k) => im.setMatrixAt(k, M.makeScale(w, 1, d).setPosition(x, 0.045, z)))
    im.receiveShadow = true
    im.frustumCulled = false
    this.scene.add(im)

    this.bulbs = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.2, 8, 6),
      new THREE.MeshBasicNodeMaterial(),
      this.bulbInfo.length,
    )
    this.bulbs.frustumCulled = false
    this.bulbs.setColorAt(0, new THREE.Color())
    this.scene.add(this.bulbs)
  }

  /** Phase of the lights at node (i, j) for traffic moving along x (axis 0) or z (axis 1): 0 green, 1 amber, 2 red. */
  signal(i: number, j: number, axis: 0 | 1) {
    const t = (this.clock + ((i + j) % 2) * 10 + axis * 10) % 20
    return t < 7.5 ? 0 : t < 9.3 ? 1 : 2
  }

  private shore() {
    for (let z = -330; z <= 330; z += 17) {
      if (Math.abs(z) > 12) this.tree(2, -337 - this.rnd() * 4, z, 0.9 + this.rnd() * 0.4)
      if (this.rnd() < 0.6 && Math.abs(z) > 20) {
        const x = -375 - this.rnd() * 22
        const c = ['#c8452f', '#e9e2cf', '#2a7e86', '#e1a93a'][Math.floor(this.rnd() * 4)]
        this.solid.cyl('#ddd6c4', x, 1.2, z, 0.05, 0.05, 2.4, 5)
        this.solid.add(new THREE.ConeGeometry(1.7, 0.7, 8), c, x, 2.5, z)
        this.solid.box('#e8e1d0', x + 1.7, 0.3, z, 0.8, 0.12, 2)
      }
    }
    this.phys.box(-446, -0.5, 0, 44, 0.5, 5)
    this.solid.box('#8a6f52', -446, -0.25, 0, 88, 0.5, 10)
    this.map.push({ x: -446, z: 0, w: 88, d: 10, color: '#a98f6d' })
    for (let x = -486; x < -410; x += 9)
      for (const z of [-4.6, 4.6]) {
        this.solid.cyl('#5f4c39', x, -3.5, z, 0.3, 0.3, 9, 6)
        this.solid.box('#5f4c39', x + 4.5, 0.95, z, 9, 0.12, 0.12)
      }
    this.collectibles.push([-482, 0], [-396, 210], [-385, -318], [355, 300], [350, -330])

    const { lighthouse: L, wheel: W } = PLACES
    this.phys.box(L.x, 12, L.z, 3, 12, 3)
    for (let k = 0; k < 6; k++)
      this.solid.cyl(k % 2 ? '#c23b22' : '#ece7da', L.x, 2 + k * 4, L.z, 3.2 - (k + 1) * 0.22, 3.2 - k * 0.22, 4, 16)
    this.solid.cyl('#2f3a3e', L.x, 24.3, L.z, 2.6, 2.6, 0.5, 16)
    this.solid.cyl('#ffe7ae', L.x, 25.8, L.z, 1.3, 1.3, 2.4, 12)
    this.solid.add(new THREE.ConeGeometry(2, 1.8, 12), '#c23b22', L.x, 27.9, L.z)
    const bm = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    })
    bm.colorNode = vec3(1, 0.86, 0.6)
      .mul(uNight)
      .mul(attribute('fade', 'float') as any)
      .mul(0.32) as any
    const cone = new THREE.CylinderGeometry(0.6, 9, 120, 14, 1, true).translate(0, -60, 0).rotateX(-Math.PI / 2 - 0.03)
    const pos = cone.attributes.position
    cone.setAttribute(
      'fade',
      new THREE.BufferAttribute(
        Float32Array.from({ length: pos.count }, (_, i) => (Math.abs(pos.getZ(i)) < 20 ? 1 : 0)),
        1,
      ),
    )
    this.beam = this.mesh(cone, bm, false, false)
    this.beam.position.set(L.x, 25.8, L.z)

    const b = new Batch()
    b.add(new THREE.TorusGeometry(19, 0.3, 6, 48), '#e8e4d8').add(new THREE.TorusGeometry(16.5, 0.18, 6, 48), '#c8452f')
    for (let k = 0; k < 8; k++)
      b.parts.push(tint(new THREE.BoxGeometry(38, 0.16, 0.16).rotateZ((k / 8) * Math.PI), '#d8d4c8'))
    this.wheel.add(new THREE.Mesh(b.geometry(), VCOL()))
    const cabG = new Batch().box('#ffffff', 0, -1.4, 0, 2, 2, 2).box('#3a4a50', 0, -1.2, 0, 2.05, 0.8, 1.6).geometry()
    for (let k = 0; k < 16; k++) {
      const m = VCOL()
      m.color.set(['#c8452f', '#e1a93a', '#2a7e86', '#ece7da'][k % 4])
      const cab = new THREE.Mesh(cabG, m)
      const a = (k / 16) * Math.PI * 2
      cab.position.set(Math.cos(a) * 19, Math.sin(a) * 19, 0)
      cab.castShadow = true
      this.wheel.add(cab)
    }
    this.wheel.position.set(W.x, 23, W.z)
    this.scene.add(this.wheel)
    for (const sx of [-1, 1])
      for (const sz of [-3, 3]) {
        const leg = new THREE.BoxGeometry(0.6, 25, 0.6).rotateZ(sx * 0.42)
        this.solid.add(leg, '#dcd7ca', W.x + sx * 5.2, 11.5, W.z + sz)
        this.phys.box(W.x + sx * 10, 2, W.z + sz, 0.6, 2, 0.6)
      }

    for (const z of [-250, -90, 90, 250]) {
      const x = 358
      const c = z % 100 ? '#c8452f' : '#d29a34'
      for (const ox of [-7, 7])
        for (const oz of [-7, 7]) {
          this.solid.box(c, x + ox, 13, z + oz, 1.1, 26, 1.1)
          this.phys.box(x + ox, 13, z + oz, 0.55, 13, 0.55)
        }
      this.solid.box(c, x, 26, z, 16, 1.6, 16)
      this.solid.box(c, x + 12, 28, z, 62, 1.8, 2.4)
      this.solid.box(c, x, 34, z, 1.2, 14, 1.2)
      this.solid.box('#dfe3df', x + 6, 26, z + 2.6, 3.4, 3, 3)
    }
    for (const z of [-170, 170]) {
      this.solid.box('#28505c', 428, 1.5, z, 26, 8, 92)
      this.solid.box('#a93f2d', 428, -2, z, 26.3, 1.6, 92.3)
      this.solid.box('#ece7da', 428, 11, z + 36, 20, 12, 10)
      for (let k = 0; k < 5; k++)
        for (let h = 0; h < 3; h++)
          this.solid.box(
            ['#b5482f', '#d29a34', '#2c6d7a', '#8a949a'][(k + h * 3) % 4],
            428,
            6.9 + h * 2.6,
            z - 34 + k * 13,
            22,
            2.5,
            11.6,
          )
      this.phys.box(428, 4, z, 13, 8, 46)
    }
  }

  private stunts() {
    for (const [x, z, yaw] of [
      [-360, 60, 0],
      [-362, -150, Math.PI],
      [346, 20, 0],
      [346, -190, Math.PI],
      [40, -346, Math.PI / 2],
      [-120, 348, -Math.PI / 2],
    ]) {
      const [w, h, l] = [6, 2.6, 11]
      const pts = [
        [-w / 2, 0, -l / 2],
        [w / 2, 0, -l / 2],
        [-w / 2, 0, l / 2],
        [w / 2, 0, l / 2],
        [-w / 2, h, l / 2],
        [w / 2, h, l / 2],
      ]
      const flat = new Float32Array(pts.flat())
      this.phys.world.createCollider(
        RAPIER.ColliderDesc.convexHull(flat)!
          .setTranslation(x, 0, z)
          .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
          .setCollisionGroups(groups(LAYER.WORLD, 0xffff)),
      )
      const shape = new THREE.Shape([
        new THREE.Vector2(-l / 2, 0),
        new THREE.Vector2(l / 2, 0),
        new THREE.Vector2(l / 2, h),
      ])
      const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false })
        .translate(0, 0, -w / 2)
        .rotateY(-Math.PI / 2)
      this.solid.add(g, '#e0a02e', x, 0.02, z, yaw)
      this.ramps.push({ x, z, yaw })
      this.map.push({ x, z, w: 7, d: 7, color: '#e0a02e' })
    }
  }

  private treeGeo(kind: 0 | 1 | 2) {
    const b = new Batch()
    if (kind === 2) {
      b.cyl('#8b7355', 0, 3.4, 0, 0.16, 0.28, 6.8, 7)
      for (let k = 0; k < 9; k++) {
        const g = new THREE.ConeGeometry(0.55, 3.4, 3)
          .scale(1, 1, 0.16)
          .translate(0, 1.7, 0)
          .rotateX(Math.PI / 2 + 0.35 + (k % 2) * 0.3)
        b.add(g, k % 2 ? '#5c8a4c' : '#4a7742', 0, 6.8, 0, (k / 9) * Math.PI * 2)
      }
    } else if (kind === 0) {
      b.cyl('#4d3a30', 0, 1.3, 0, 0.16, 0.26, 2.6, 6)
      for (const [x, y, z, s, c] of [
        [0, 4, 0, 1.9, '#f0b9c3'],
        [1.4, 3.4, 0.5, 1.3, '#e9a5b4'],
        [-1.2, 3.5, -0.7, 1.4, '#f6cfd4'],
        [0.2, 3.5, 1.4, 1.2, '#eeb1bd'],
        [-0.3, 3.3, -1.5, 1.2, '#f3c3cb'],
      ] as const)
        b.add(new THREE.IcosahedronGeometry(s, 1), c, x, y, z)
    } else {
      b.cyl('#574534', 0, 1.2, 0, 0.15, 0.24, 2.4, 6)
      for (const [x, y, z, s, c] of [
        [0, 3.1, 0, 1.6, '#4c6b43'],
        [0.9, 4, 0.2, 1.1, '#5b7c4b'],
        [-0.8, 4.3, -0.3, 1, '#43613d'],
        [0.1, 5.2, 0, 0.8, '#638552'],
      ] as const)
        b.add(new THREE.IcosahedronGeometry(s, 1).scale(1, 0.6, 1), c, x, y, z)
    }
    return b.geometry()
  }

  private finish() {
    this.boxes.forEach((list, kind) => {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), facade(kind as 0 | 1 | 2), list.length)
      const c = new THREE.Color()
      list.forEach((b, i) => {
        im.setMatrixAt(i, M.makeScale(b.w, b.h, b.d).setPosition(b.x, b.y, b.z))
        im.setColorAt(i, c.set(b.c))
      })
      im.castShadow = im.receiveShadow = true
      im.frustumCulled = false
      this.scene.add(im)
    })
    this.mesh(this.solid.geometry(), VCOL())

    const map = signAtlas()
    const sm = new THREE.MeshBasicNodeMaterial()
    const tex: any = texture(map)
    sm.colorNode = tex.rgb.mul(mix(float(0.62), float(0.98), uNight)) as any
    this.mesh(this.mergeSigns(), sm, false, false)

    const wg = new THREE.BufferGeometry()
    wg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.wires), 3))
    this.scene.add(new THREE.LineSegments(wg, new THREE.LineBasicNodeMaterial({ color: '#23282a' })))

    for (const kind of [0, 1, 2] as const) {
      const list = this.trees.filter((t) => t.kind === kind)
      const im = new THREE.InstancedMesh(this.treeGeo(kind), VCOL(), list.length)
      list.forEach((t, i) => {
        V.set(t.x, groundY(t.x, t.z), t.z)
        im.setMatrixAt(i, M.compose(V, Q.setFromAxisAngle(UP, t.yaw), S.setScalar(t.s)))
      })
      S.setScalar(1)
      im.castShadow = im.receiveShadow = true
      im.frustumCulled = false
      this.scene.add(im)
    }

    const geos: Record<BreakKind, THREE.BufferGeometry> = {
      lamp: new Batch().cyl('#515c5e', 0, 3, 0, 0.07, 0.11, 6, 6).box('#515c5e', 0, 6, 0.7, 0.1, 0.1, 1.5).geometry(),
      vending: new Batch()
        .box('#d8dcd8', 0, 0.95, 0, 1.1, 1.9, 0.8)
        .box('#c8382b', 0, 1.72, 0.41, 1, 0.24, 0.04)
        .box('#f7f1da', 0, 1.2, 0.41, 0.96, 0.66, 0.04)
        .box('#2a7e86', 0, 1.33, 0.44, 0.86, 0.2, 0.04)
        .box('#e1a93a', 0, 1.04, 0.44, 0.86, 0.18, 0.04)
        .box('#2a3032', 0, 0.35, 0.41, 0.7, 0.24, 0.04)
        .geometry(),
      bin: new Batch()
        .cyl('#4b6a62', 0, 0.45, 0, 0.32, 0.28, 0.9, 10)
        .cyl('#2f4540', 0, 0.94, 0, 0.35, 0.35, 0.1, 10)
        .geometry(),
      cone: new Batch()
        .cyl('#e2572b', 0, 0.38, 0, 0.05, 0.2, 0.7, 8)
        .box('#e2572b', 0, 0.03, 0, 0.5, 0.06, 0.5)
        .cyl('#f0ece0', 0, 0.42, 0, 0.1, 0.13, 0.14, 8)
        .geometry(),
      crate: new Batch().box('#a77d4d', 0, 0.5, 0, 1, 1, 1).box('#7d5b36', 0, 0.5, 0, 1.04, 0.12, 1.04).geometry(),
    }
    for (const [x, z] of [
      [-352, 40],
      [340, 0],
      [20, -346],
      [-100, 348],
    ])
      for (let k = 0; k < 4; k++) this.prop('cone', x + k * 1.6, z, 0)
    for (const kind of Object.keys(geos) as BreakKind[]) {
      const list = this.props.filter((p) => p.kind === kind)
      const im = new THREE.InstancedMesh(geos[kind], VCOL(), list.length)
      list.forEach((p, i) => im.setMatrixAt(i, this.rest(p)))
      im.castShadow = im.receiveShadow = true
      im.frustumCulled = false
      this.scene.add((this.propMesh[kind] = im))
    }

    const lamps = this.props.filter((p) => p.kind === 'lamp')
    const hm = new THREE.MeshBasicNodeMaterial()
    hm.colorNode = mix(vec3(0.6, 0.6, 0.56), vec3(2.6, 1.9, 1.15), uNight) as any
    this.lampHead = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.3, 0.1, 0.7).translate(0, 5.93, 1.3),
      hm,
      lamps.length,
    )
    const gm = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const uvp: any = attribute('uv', 'vec2')
    gm.colorNode = vec3(1, 0.66, 0.34)
      .mul(
        float(1)
          .sub(smoothstep(0, 0.5, uvp.sub(0.5).length()))
          .pow(2.2),
      )
      .mul(uNight)
      .mul(0.4) as any
    this.lampGlow = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(19, 19).rotateX(-Math.PI / 2).translate(0, 0.035, 1.5),
      gm,
      lamps.length,
    )
    lamps.forEach((p, i) => {
      this.rest(p)
      this.lampHead.setMatrixAt(i, M)
      this.lampGlow.setMatrixAt(i, M)
    })
    for (const m of [this.lampHead, this.lampGlow]) {
      m.frustumCulled = false
      this.scene.add(m)
    }
  }

  private mergeSigns() {
    const n = this.signs.length
    const pos = new Float32Array(n * 18)
    const uv = new Float32Array(n * 12)
    this.signs.forEach((s, i) => {
      const g = s.toNonIndexed()
      pos.set(g.attributes.position.array, i * 18)
      uv.set(g.attributes.uv.array, i * 12)
    })
    const out = new THREE.BufferGeometry()
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    out.computeVertexNormals()
    return out
  }

  private rest(p: Prop) {
    return M.compose(V.set(p.x, p.y, p.z), Q.setFromAxisAngle(UP, p.yaw), S)
  }

  /** Turns resting props near a moving car into rigid bodies. Returns the strongest hit, for sound and effects. */
  smash(x: number, y: number, z: number, vx: number, vz: number, reach: number) {
    let hit: Prop | null = null
    for (const gx of [-20, 0, 20])
      for (const gz of [-20, 0, 20]) {
        for (const p of this.grid.get(this.cellKey(x + gx, z + gz)) ?? []) {
          const spec = BREAKABLES[p.kind]
          if (p.body || Math.abs(p.y - y) > 3 || Math.hypot(p.x - x, p.z - z) > reach + spec.r) continue
          const [hx, hy, hz] = spec.half
          const w = this.phys.world
          p.body = w.createRigidBody(
            RAPIER.RigidBodyDesc.dynamic()
              .setTranslation(p.x, p.y + hy + 0.05, p.z)
              .setRotation({ x: 0, y: Math.sin(p.yaw / 2), z: 0, w: Math.cos(p.yaw / 2) })
              .setLinvel(vx * 0.8, 2.2, vz * 0.8)
              .setAngvel({ x: vz * 0.35, y: Math.random() * 3, z: -vx * 0.35 }),
          )
          w.createCollider(
            RAPIER.ColliderDesc.cuboid(hx, hy, hz)
              .setMass(spec.mass)
              .setCollisionGroups(groups(LAYER.PROP, LAYER.WORLD | LAYER.PROP)),
            p.body,
          )
          this.live.push(p)
          if (p.kind === 'lamp') {
            for (const m of [this.lampGlow, this.lampHead]) {
              m.setMatrixAt(p.i, ZERO)
              m.instanceMatrix.needsUpdate = true
            }
          }
          hit = p
        }
      }
    return hit
  }

  update(dt: number) {
    this.clock += dt
    this.wheel.rotation.z += dt * 0.06
    for (const c of this.wheel.children.slice(1)) c.rotation.z = -this.wheel.rotation.z
    this.beam.rotation.y += dt * 0.5

    const key = `${this.signal(0, 0, 0)}${this.signal(0, 0, 1)}`
    if (key !== this.phaseKey) {
      this.phaseKey = key
      const c = new THREE.Color()
      this.bulbInfo.forEach((b, k) => {
        const s = this.signal(b.i, b.j, b.axis)
        const [sx, sz] = [
          [1, 1],
          [-1, -1],
          [1, -1],
          [-1, 1],
        ][k % 4]
        const along = 5.6 + (s === 0 ? 0.45 : s === 1 ? 0 : -0.45)
        const x = nodeAt(b.i) + sx * (b.axis ? 8.8 : along)
        const z = nodeAt(b.j) + sz * (b.axis ? along : 8.8)
        M.makeScale(1, 1, 1.15).setPosition(x, 5.6, z)
        this.bulbs.setMatrixAt(k, M)
        this.bulbs.setColorAt(k, c.set(['#22d3a0', '#ffb020', '#ff3b28'][s]).multiplyScalar(1.7))
      })
      this.bulbs.instanceMatrix.needsUpdate = true
      this.bulbs.instanceColor!.needsUpdate = true
    }

    for (const p of this.live) {
      if (p.body!.isSleeping()) continue
      const t = p.body!.translation()
      const q = p.body!.rotation()
      const hy = BREAKABLES[p.kind].half[1]
      Q.set(q.x, q.y, q.z, q.w)
      V.set(0, -hy, 0).applyQuaternion(Q)
      M.compose(V.set(V.x + t.x, V.y + t.y, V.z + t.z), Q, S)
      this.propMesh[p.kind].setMatrixAt(p.i, M)
      this.propMesh[p.kind].instanceMatrix.needsUpdate = true
    }
    if (this.live.length > 40) {
      const p = this.live.shift()!
      this.phys.world.removeRigidBody(p.body!)
      p.body = undefined
      this.propMesh[p.kind].setMatrixAt(p.i, this.rest(p))
      this.propMesh[p.kind].instanceMatrix.needsUpdate = true
      if (p.kind === 'lamp')
        for (const m of [this.lampGlow, this.lampHead]) {
          m.setMatrixAt(p.i, M)
          m.instanceMatrix.needsUpdate = true
        }
    }
  }
}
