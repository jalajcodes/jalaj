import * as THREE from 'three/webgpu'
import { clamp } from './core'

/** Bones in draw order, with the rest position of each joint in metres. Left is +x, and side +1. */
export const JOINT: [number, number, number][] = [
  [0, 0.94, 0],
  [0, 1.06, 0],
  [0, 1.2, 0],
  [0, 1.5, 0],
  [0.178, 1.4, 0],
  [0.178, 1.13, 0],
  [0.178, 0.885, 0],
  [-0.178, 1.4, 0],
  [-0.178, 1.13, 0],
  [-0.178, 0.885, 0],
  [0.092, 0.91, 0],
  [0.092, 0.49, 0],
  [0.092, 0.09, 0],
  [-0.092, 0.91, 0],
  [-0.092, 0.49, 0],
  [-0.092, 0.09, 0],
]
export const PARENT = [-1, 0, 1, 2, 2, 4, 5, 2, 7, 8, 0, 10, 11, 0, 13, 14]
export const BONE = { pelvis: 0, belly: 1, chest: 2, head: 3, armL: 4, armR: 7, legL: 10, legR: 13 }
export const BONES = JOINT.length

/** Palette slots a vertex can take its colour from. */
export const SLOT = {
  skin: 0,
  hair: 1,
  top: 2,
  legs: 3,
  shoe: 4,
  fore: 5,
  accent: 6,
  dark: 7,
  white: 8,
  shin: 9,
  lip: 10,
  sleeve: 11,
}
export const SLOTS = 12

/** Optional pieces, one bit each. A person's mask says which of them are shown. */
export const PIECE = {
  crop: 1,
  bob: 2,
  long: 4,
  tail: 8,
  cap: 16,
  skirt: 32,
  vest: 64,
  bag: 128,
  gun: 256,
  jacket: 512,
  hood: 1024,
  glasses: 2048,
  tie: 4096,
  /** Closed eyelids, shown for a moment to blink. */
  lids: 8192,
  helmet: 16384,
  coat: 32768,
  phone: 65536,
  umbrella: 131072,
}

/** One cross-section: centre, half-width, half-depth, two bones and how much the second one counts. */
type Ring = [x: number, y: number, z: number, rx: number, rz: number, b0: number, b1?: number, w?: number]

class Sculpt {
  pos: number[] = []
  bind: number[] = []
  bit: number[] = []
  shade: number[] = []
  index: number[] = []

  /** Far-away people use the same body with fewer sides to every tube. */
  constructor(private coarse = false) {}

  private vertex(x: number, y: number, z: number, b0: number, b1: number, w: number, slot: number, bit: number) {
    this.pos.push(x, y, z)
    this.bind.push(b0, b1, w, slot)
    this.bit.push(bit)
    this.shade.push(1)
    return this.pos.length / 3 - 1
  }

  /** Turns the triangles added since `from` the right way out, whichever way the shape was described. */
  private outward(from: number) {
    let vol = 0
    const p = this.pos
    const ix = this.index
    for (let i = from; i < ix.length; i += 3) {
      const [a, b, c] = [ix[i] * 3, ix[i + 1] * 3, ix[i + 2] * 3]
      vol +=
        p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) +
        p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) +
        p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])
    }
    if (vol < 0)
      for (let i = from; i < ix.length; i += 3) {
        const t = ix[i + 1]
        ix[i + 1] = ix[i + 2]
        ix[i + 2] = t
      }
  }

  /** Skins a tube over a stack of cross-sections. `shape` below 1 squares the corners off. */
  loft(
    slot: number,
    rings: Ring[],
    seg = 10,
    bit = 0,
    shape = 1,
    bend?: (a: number, r: Ring) => [number, number, number],
  ) {
    const from = this.index.length
    if (this.coarse) seg = Math.max(5, Math.round(seg * 0.55))
    const rows = rings.map((r) => {
      const [x, y, z, rx, rz, b0, b1 = b0, w = 0] = r
      return Array.from({ length: seg }, (_, i) => {
        const a = (i / seg) * Math.PI * 2
        const c = Math.cos(a)
        const s = Math.sin(a)
        const at: [number, number, number] = bend
          ? bend(a, r)
          : [x + Math.sign(c) * Math.abs(c) ** shape * rx, y, z + Math.sign(s) * Math.abs(s) ** shape * rz]
        return this.vertex(...at, b0, b1, w, slot, bit)
      })
    })
    for (let k = 1; k < rows.length; k++)
      for (let i = 0; i < seg; i++) {
        const j = (i + 1) % seg
        this.index.push(rows[k - 1][i], rows[k][i], rows[k][j], rows[k - 1][i], rows[k][j], rows[k - 1][j])
      }
    for (const [row, r, flip] of [
      [rows[0], rings[0], true],
      [rows[rows.length - 1], rings[rings.length - 1], false],
    ] as const) {
      const [x, , z, , , b0, b1 = b0, w = 0] = r
      const y = row.reduce((t, i) => t + this.pos[i * 3 + 1], 0) / seg
      const rim = row.map((k) =>
        this.vertex(this.pos[k * 3], this.pos[k * 3 + 1], this.pos[k * 3 + 2], b0, b1, w, slot, bit),
      )
      const mid = this.vertex(x, y, z, b0, b1, w, slot, bit)
      for (let i = 0; i < seg; i++) {
        const j = (i + 1) % seg
        if (flip) this.index.push(mid, rim[i], rim[j])
        else this.index.push(mid, rim[j], rim[i])
      }
    }
    this.outward(from)
  }

  blob(
    slot: number,
    bone: number,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    bit = 0,
    seg = 7,
  ) {
    const rings: Ring[] = []
    const n = this.coarse ? 3 : 5
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI
      const r = Math.max(0.05, Math.sin(a))
      rings.push([x, y + Math.cos(a) * ry, z, rx * r, rz * r, bone])
    }
    this.loft(slot, rings, seg, bit)
  }

  solid(g: THREE.BufferGeometry, slot: number, bone: number, x: number, y: number, z: number, bit = 0) {
    const from = this.index.length
    const p = g.attributes.position
    const at = this.pos.length / 3
    for (let i = 0; i < p.count; i++) this.vertex(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z, bone, bone, 0, slot, bit)
    for (let i = 0; i < g.index!.count; i++) this.index.push(at + g.index!.getX(i))
    this.outward(from)
  }

  geometry() {
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('bind', new THREE.Float32BufferAttribute(this.bind, 4))
    g.setAttribute('piece', new THREE.Float32BufferAttribute(this.bit, 1))
    g.setAttribute('shade', new THREE.Float32BufferAttribute(this.shade, 1))
    g.setIndex(this.index)
    g.computeVertexNormals()
    return g
  }
}

const TORSO: Ring[] = [
  [0, 0.895, 0, 0.17, 0.124, BONE.pelvis],
  [0, 0.95, 0, 0.17, 0.122, BONE.pelvis],
  [0, 1.02, 0, 0.157, 0.11, BONE.pelvis, BONE.belly, 0.5],
  [0, 1.09, 0, 0.15, 0.104, BONE.belly],
  [0, 1.16, 0.002, 0.155, 0.108, BONE.belly, BONE.chest, 0.5],
  [0, 1.25, 0.006, 0.169, 0.117, BONE.chest],
  [0, 1.33, 0.004, 0.176, 0.115, BONE.chest],
  [0, 1.385, -0.002, 0.173, 0.102, BONE.chest],
  [0, 1.425, -0.007, 0.152, 0.086, BONE.chest],
  [0, 1.455, -0.01, 0.11, 0.07, BONE.chest],
  [0, 1.482, -0.008, 0.062, 0.057, BONE.chest],
]
/** Width, depth and depth offset of the torso at a height, for things worn on top of it. */
const torsoAt = (y: number) => {
  const i = clamp(
    TORSO.findIndex((r) => r[1] >= y),
    1,
    TORSO.length - 1,
  )
  const [a, b] = [TORSO[i - 1], TORSO[i]]
  const t = clamp((y - a[1]) / (b[1] - a[1]), 0, 1)
  return [3, 4, 2].map((k) => (a[k] as number) + ((b[k] as number) - (a[k] as number)) * t)
}

const HEAD: [y: number, rx: number, rz: number, z: number][] = [
  [1.795, 0.012, 0.014, -0.008],
  [1.783, 0.05, 0.058, -0.008],
  [1.755, 0.074, 0.088, -0.006],
  [1.715, 0.084, 0.101, -0.002],
  [1.67, 0.085, 0.102, 0.002],
  [1.625, 0.081, 0.095, 0.008],
  [1.585, 0.07, 0.082, 0.017],
  [1.555, 0.054, 0.064, 0.026],
  [1.535, 0.03, 0.036, 0.034],
]
const headAt = (y: number) => {
  for (let i = 1; i < HEAD.length; i++) {
    const [a, b] = [HEAD[i - 1], HEAD[i]]
    if (y >= b[0]) {
      const t = Math.min(1, (a[0] - y) / (a[0] - b[0]))
      return [1, 2, 3].map((k) => a[k] + (b[k] - a[k]) * t)
    }
  }
  return HEAD[HEAD.length - 1].slice(1)
}

/** Lets a vertex of a skirt or coat follow the nearer leg, more so towards the hem. */
function hang(S: Sculpt, i: number, top: number, drop: number) {
  const x = S.pos[i * 3]
  const y = S.pos[i * 3 + 1]
  if (y > top) return
  S.bind[i * 4] = BONE.pelvis
  S.bind[i * 4 + 1] = x > 0 ? BONE.legL : BONE.legR
  S.bind[i * 4 + 2] = clamp((top - y) / drop, 0, 1) * Math.min(1, Math.abs(x) / 0.09) * 0.8
}

/** Soft shadow painted into the places where a body shades itself, as the lights alone leave people looking flat. */
function shadeAt(S: Sculpt, i: number) {
  const [x, y, z] = [Math.abs(S.pos[i * 3]), S.pos[i * 3 + 1], S.pos[i * 3 + 2]]
  const [b0, , , slot] = S.bind.slice(i * 4, i * 4 + 4)
  const near = (at: number, r: number) => Math.max(0, 1 - Math.abs(y - at) / r)
  const arm = b0 === 4 || b0 === 5 || b0 === 7 || b0 === 8
  let k = 1
  if (slot === SLOT.skin && y > 1.44) k -= near(1.5, 0.05) * 0.3
  if (slot === SLOT.hair) k -= near(1.6, 0.13) * 0.25
  if (slot === SLOT.top || slot === SLOT.accent) k -= near(0.93, 0.07) * 0.2 + near(1.46, 0.03) * 0.15
  if (arm) k -= clamp((0.178 - x) / 0.05, 0, 1) * 0.3 * near(1.3, 0.24) + near(1.15, 0.035) * 0.12
  if (slot === SLOT.legs || slot === SLOT.shin)
    k -= clamp((0.085 - x) / 0.06, 0, 1) * near(0.78, 0.3) * 0.35 + near(0.5, 0.05) * 0.1 + near(0.1, 0.05) * 0.15
  if (slot === SLOT.legs) k -= near(0.86, 0.06) * 0.15
  if (slot === SLOT.shoe && z < 0) k -= 0.1
  return k
}

export function sculpt(coarse = false) {
  const S = new Sculpt(coarse)
  const { pelvis, belly, chest, head } = BONE

  /** A strip running down the front of the torso, following its curve. */
  const strip = (slot: number, bit: number, w0: number, w1: number, from: number, to: number) => {
    const n = 7
    const h = (from - to) / n
    for (let i = 0; i < n; i++) {
      const y = from - (i + 0.5) * h
      const front = (k: number) => torsoAt(k)[1] + torsoAt(k)[2]
      const g = new THREE.BoxGeometry(w0 + ((w1 - w0) * i) / n, h * 1.08, 0.01)
      g.rotateX(Math.atan2(front(y + h / 2) - front(y - h / 2), h))
      S.solid(g, slot, y > 1.2 ? chest : y > 1.03 ? belly : pelvis, 0, y, front(y), bit)
    }
  }

  S.loft(SLOT.top, TORSO, 14, 0, 0.9)
  S.loft(
    SLOT.legs,
    [
      [0, 0.875, 0, 0.06, 0.07, pelvis],
      [0, 0.89, -0.004, 0.125, 0.095, pelvis],
      [0, 0.92, -0.006, 0.152, 0.11, pelvis],
      [0, 0.98, 0, 0.144, 0.102, pelvis],
    ],
    12,
  )
  S.loft(
    SLOT.skin,
    [
      [0, 1.44, -0.008, 0.052, 0.052, chest],
      [0, 1.49, -0.004, 0.047, 0.049, chest, head, 0.4],
      [0, 1.56, 0.002, 0.046, 0.05, head],
    ],
    10,
  )

  S.loft(
    SLOT.skin,
    HEAD.map(([y, rx, rz, z]): Ring => [0, y, z, rx, rz, head]),
    14,
  )
  S.loft(
    SLOT.skin,
    [
      [0, 1.672, 0.097, 0.006, 0.008, head],
      [0, 1.65, 0.103, 0.0075, 0.011, head],
      [0, 1.632, 0.109, 0.011, 0.014, head],
      [0, 1.62, 0.107, 0.0145, 0.014, head],
      [0, 1.612, 0.101, 0.009, 0.01, head],
    ],
    7,
  )
  S.blob(SLOT.lip, head, 0, 1.5895, 0.0945, 0.02, 0.0042, 0.0085, 0, 7)
  S.blob(SLOT.lip, head, 0, 1.5815, 0.0935, 0.0175, 0.0052, 0.009, 0, 7)
  S.blob(SLOT.skin, head, 0, 1.556, 0.072, 0.022, 0.014, 0.018, 0, 7)
  for (const s of [-1, 1]) {
    S.blob(SLOT.skin, head, s * 0.085, 1.645, -0.004, 0.012, 0.026, 0.018, 0, 6)
    S.blob(SLOT.white, head, s * 0.034, 1.657, 0.0895, 0.0155, 0.0105, 0.009, 0, 7)
    S.blob(SLOT.dark, head, s * 0.033, 1.657, 0.0965, 0.0078, 0.0095, 0.0045, 0, 6)
    S.blob(SLOT.skin, head, s * 0.0345, 1.6665, 0.0905, 0.018, 0.0055, 0.0095, 0, 7)
    S.blob(SLOT.skin, head, s * 0.034, 1.6575, 0.0915, 0.0172, 0.0115, 0.0112, PIECE.lids, 7)
    S.solid(
      new THREE.BoxGeometry(0.036, 0.0065, 0.012).rotateZ(s * 0.03).rotateY(s * 0.24),
      SLOT.hair,
      head,
      s * 0.035,
      1.682,
      0.094,
    )
  }

  /** A shell of hair over the skull, ending at a height that depends on the direction around the head. */
  const hair = (bit: number, hem: (front: number, side: number) => number, puff: number, seg = 18) => {
    const rows = 9
    const rings: Ring[] = Array.from({ length: rows }, (_, i): Ring => [0, i / (rows - 1), 0, 0, 0, head])
    S.loft(SLOT.hair, rings, seg, bit, 1, (a, [, t]) => {
      const c = Math.cos(a)
      const s = Math.sin(a)
      const low = hem(s, Math.abs(c))
      const y = 1.812 + (low - 1.812) * t ** 1.35
      const [rx, rz, z] = headAt(clamp(y, 1.6, 1.7))
      const over = y > 1.7 ? Math.sqrt(Math.max(0.002, 1 - ((y - 1.7) / 0.113) ** 2)) : 1
      const d = puff * (0.6 + 0.4 * Math.sin(t * Math.PI))
      const lock = 1 + 0.035 * Math.sin(a * 6 + 1) * t
      return [c * (rx + d) * over * lock, y, z - 0.004 + s * (rz + d) * over * lock]
    })
  }
  const mixHem = (front: number, side: number, f: number, s: number, b: number) =>
    front > 0.25 ? f + (s - f) * side ** 5 : front > -0.15 ? s : b + (s - b) * side ** 3
  hair(
    PIECE.crop,
    (f, s) => mixHem(f, s, 1.722, 1.672, 1.585) + 0.013 * Math.sin(s * 17) - (f > 0.25 ? 0.01 * Math.cos(s * 9) : 0),
    0.017,
  )
  hair(PIECE.bob, (f, s) => mixHem(f, s, 1.7, 1.565, 1.53) + 0.005 * Math.sin(s * 21), 0.026)
  hair(PIECE.long, (f, s) => mixHem(f, s, 1.712, 1.52, 1.43), 0.024)
  S.loft(
    SLOT.hair,
    [
      [0, 1.75, -0.1, 0.02, 0.02, head],
      [0, 1.765, -0.13, 0.034, 0.03, head],
      [0, 1.72, -0.16, 0.036, 0.032, head],
      [0, 1.63, -0.165, 0.033, 0.028, head],
      [0, 1.54, -0.15, 0.024, 0.02, head],
      [0, 1.47, -0.138, 0.006, 0.006, head],
    ],
    8,
    PIECE.tail,
  )

  S.loft(
    SLOT.accent,
    [
      [0, 1.735, 0, 0.101, 0.118, head],
      [0, 1.775, -0.002, 0.104, 0.121, head],
      [0, 1.8, 0.002, 0.118, 0.137, head],
      [0, 1.83, 0.006, 0.108, 0.128, head],
      [0, 1.842, 0.004, 0.05, 0.06, head],
    ],
    14,
    PIECE.cap,
  )
  S.loft(
    SLOT.dark,
    [
      [0, 1.734, 0.09, 0.082, 0.074, head],
      [0, 1.744, 0.088, 0.084, 0.076, head],
    ],
    12,
    PIECE.cap,
  )
  S.solid(new THREE.BoxGeometry(0.03, 0.026, 0.008), SLOT.white, head, 0, 1.776, 0.121, PIECE.cap)

  for (const s of [-1, 1]) {
    const lens = new THREE.TorusGeometry(0.0215, 0.003, 4, 10)
    S.solid(lens, SLOT.dark, head, s * 0.035, 1.655, 0.108, PIECE.glasses)
    S.solid(new THREE.BoxGeometry(0.004, 0.005, 0.1), SLOT.dark, head, s * 0.082, 1.662, 0.052, PIECE.glasses)

    const [arm, fore, hand] = s > 0 ? [4, 5, 6] : [7, 8, 9]
    const [thigh, shin, foot] = s > 0 ? [10, 11, 12] : [13, 14, 15]
    const ax = s * 0.178
    S.loft(
      SLOT.sleeve,
      [
        [s * 0.142, 1.449, -0.006, 0.016, 0.024, chest],
        [s * 0.15, 1.442, -0.005, 0.036, 0.044, chest, arm, 0.2],
        [s * 0.161, 1.425, -0.003, 0.049, 0.055, chest, arm, 0.45],
        [s * 0.17, 1.395, 0, 0.056, 0.06, chest, arm, 0.75],
        [s * 0.175, 1.35, 0, 0.054, 0.058, arm],
        [s * 0.177, 1.26, 0, 0.047, 0.051, arm],
        [ax, 1.18, 0, 0.043, 0.046, arm],
        [ax, 1.145, 0, 0.044, 0.046, arm, fore, 0.35],
      ],
      9,
    )
    S.loft(
      SLOT.fore,
      [
        [ax, 1.17, 0, 0.0415, 0.0445, arm, fore, 0.15],
        [ax, 1.13, 0, 0.042, 0.0445, arm, fore, 0.5],
        [ax, 1.08, 0.002, 0.041, 0.043, fore],
        [ax, 1, 0.002, 0.036, 0.038, fore],
        [ax, 0.915, 0, 0.031, 0.032, fore],
        [ax, 0.9, 0, 0.027, 0.028, fore],
      ],
      9,
    )
    S.loft(
      SLOT.skin,
      [
        [ax, 0.92, 0, 0.021, 0.026, fore, hand, 0.4],
        [ax, 0.88, 0.002, 0.021, 0.031, hand],
        [ax, 0.84, 0.004, 0.0205, 0.041, hand],
        [ax, 0.805, 0.006, 0.0165, 0.041, hand],
        ...((coarse
          ? [
              [ax - s * 0.008, 0.755, 0.01, 0.014, 0.034, hand],
              [ax - s * 0.018, 0.725, 0.014, 0.008, 0.02, hand],
            ]
          : [[ax, 0.792, 0.006, 0.01, 0.036, hand]]) as Ring[]),
      ],
      8,
    )
    if (!coarse)
      for (const [fz, len] of [
        [-0.026, 0.062],
        [-0.005, 0.076],
        [0.016, 0.082],
        [0.036, 0.074],
      ])
        S.loft(
          SLOT.skin,
          [
            [ax, 0.806, fz, 0.0095, 0.0098, hand],
            [ax - s * 0.003, 0.806 - len * 0.45, fz, 0.0092, 0.0094, hand],
            [ax - s * 0.013, 0.806 - len * 0.8, fz * 0.94, 0.0082, 0.0084, hand],
            [ax - s * 0.023, 0.806 - len, fz * 0.9, 0.0045, 0.0045, hand],
          ],
          6,
        )
    S.loft(
      SLOT.skin,
      [
        [ax, 0.865, 0.022, 0.011, 0.012, hand],
        [ax - s * 0.006, 0.835, 0.046, 0.011, 0.012, hand],
        [ax - s * 0.012, 0.8, 0.055, 0.008, 0.009, hand],
      ],
      6,
    )

    const lx = s * 0.092
    S.loft(
      SLOT.legs,
      [
        [s * 0.06, 0.95, -0.004, 0.072, 0.092, pelvis],
        [s * 0.07, 0.89, -0.004, 0.08, 0.1, pelvis, thigh, 0.45],
        [s * 0.082, 0.82, 0, 0.084, 0.096, thigh],
        [lx, 0.72, 0.003, 0.073, 0.083, thigh],
        [lx, 0.6, 0.004, 0.061, 0.069, thigh],
        [lx, 0.53, 0.004, 0.0575, 0.0645, thigh, shin, 0.25],
      ],
      11,
    )
    S.loft(
      SLOT.shin,
      [
        [lx, 0.55, 0.003, 0.05, 0.057, thigh, shin, 0.12],
        [lx, 0.49, 0.004, 0.0545, 0.061, thigh, shin, 0.5],
        [lx, 0.43, -0.002, 0.054, 0.061, shin],
        [lx, 0.34, -0.008, 0.053, 0.061, shin],
        [lx, 0.22, -0.004, 0.047, 0.053, shin],
        [lx, 0.11, 0, 0.047, 0.058, shin],
        [lx, 0.085, 0, 0.047, 0.059, shin],
      ],
      10,
    )
    S.loft(
      SLOT.white,
      [
        [lx, 0, 0.045, 0.043, 0.128, foot],
        [lx, 0.026, 0.045, 0.046, 0.132, foot],
      ],
      12,
      0,
      0.75,
    )
    S.loft(
      SLOT.shoe,
      [
        [lx, 0.024, 0.045, 0.044, 0.128, foot],
        [lx, 0.05, 0.043, 0.044, 0.124, foot],
        [lx, 0.075, 0.032, 0.041, 0.084, foot],
        [lx, 0.105, 0, 0.035, 0.048, foot],
        [lx, 0.125, -0.004, 0.034, 0.044, foot, shin, 0.6],
      ],
      12,
      0,
      0.85,
    )

    S.solid(new THREE.BoxGeometry(0.052, 0.058, 0.03), SLOT.dark, chest, s * 0.085, 1.2, 0.128, PIECE.vest)
  }

  /** A layer worn open over the torso: its front edge dips inside the body, which leaves the shirt showing. */
  const open = (bit: number, rings: Ring[], pad: number, gap: number) =>
    S.loft(SLOT.accent, rings, 24, bit, 1, (angle, [, y]) => {
      // Crowds the points either side of the gap onto its edge, so that the cloth ends in a clean line.
      const off = angle - Math.PI / 2
      const far = Math.abs(off)
      const inner = far < gap
      const near = gap > 0 && far > 0.01 && far < gap + 0.25
      const a = near ? Math.PI / 2 + Math.sign(off) * gap * (inner ? 0.97 : 1.03) : angle
      const c = Math.cos(a)
      const s = Math.sin(a)
      const [w, d, z] = torsoAt(clamp(y, 0.9, 1.47))
      const hem = Math.max(0, 0.95 - y) * 0.16
      const k = inner ? 0.8 : 1
      return [
        Math.sign(c) * Math.abs(c) ** 0.9 * (w + pad + hem) * k,
        y,
        z + Math.sign(s) * Math.abs(s) ** 0.9 * (d + pad + hem) * k,
      ]
    })
  const wrap = (low: number[]): Ring[] => [
    ...low.map((y): Ring => [0, y, 0, 0, 0, pelvis]),
    [0, 1.02, 0, 0, 0, pelvis, belly, 0.5],
    [0, 1.1, 0, 0, 0, belly],
    [0, 1.17, 0, 0, 0, belly, chest, 0.5],
    [0, 1.26, 0, 0, 0, chest],
    [0, 1.35, 0, 0, 0, chest],
    [0, 1.41, 0, 0, 0, chest],
    [0, 1.45, 0, 0, 0, chest],
    [0, 1.475, 0, 0, 0, chest],
  ]
  open(PIECE.jacket, wrap([0.86, 0.94]), 0.013, 0.3)
  const tails = S.bit.length
  open(PIECE.coat, wrap([0.52, 0.64, 0.76, 0.86, 0.94]), 0.018, 0)
  for (let i = tails; i < S.bit.length; i++) hang(S, i, 0.92, 0.55)
  for (const bit of [PIECE.jacket, PIECE.coat])
    S.loft(
      SLOT.accent,
      [
        [0, 1.44, -0.022, 0.09, 0.07, chest],
        [0, 1.475, -0.024, 0.085, 0.068, chest],
        [0, 1.505, -0.03, 0.078, 0.06, chest],
      ],
      12,
      bit,
    )
  S.loft(
    SLOT.top,
    [
      [0, 1.452, -0.008, 0.078, 0.066, chest],
      [0, 1.474, -0.008, 0.066, 0.062, chest],
      [0, 1.486, -0.008, 0.057, 0.056, chest],
    ],
    12,
  )
  S.loft(
    SLOT.dark,
    [
      [0, 0.93, -0.002, 0.1735, 0.1255, pelvis],
      [0, 0.958, -0.001, 0.1725, 0.1245, pelvis],
    ],
    14,
    PIECE.tie,
    0.9,
  )
  S.solid(new THREE.BoxGeometry(0.034, 0.03, 0.008), SLOT.white, pelvis, 0, 0.944, 0.127, PIECE.tie)
  S.loft(
    SLOT.top,
    [
      [0, 1.4, -0.1, 0.05, 0.03, chest],
      [0, 1.44, -0.095, 0.098, 0.05, chest],
      [0, 1.49, -0.07, 0.09, 0.055, chest],
      [0, 1.515, -0.06, 0.05, 0.035, chest],
    ],
    10,
    PIECE.hood,
  )
  strip(SLOT.accent, PIECE.tie, 0.026, 0.05, 1.465, 1.08)

  S.loft(
    SLOT.dark,
    [
      [0, 1.09, 0, 0.162, 0.118, belly],
      [0, 1.17, 0.002, 0.168, 0.124, belly, chest, 0.5],
      [0, 1.27, 0.006, 0.184, 0.132, chest],
      [0, 1.36, 0.002, 0.166, 0.126, chest],
      [0, 1.42, -0.006, 0.118, 0.1, chest],
    ],
    14,
    PIECE.vest,
    0.85,
  )
  S.loft(
    SLOT.dark,
    [
      [0, 0.95, 0, 0.177, 0.129, pelvis],
      [0, 0.992, 0, 0.17, 0.123, pelvis, belly, 0.3],
    ],
    14,
    PIECE.vest,
    0.9,
  )

  S.solid(new THREE.BoxGeometry(0.27, 0.2, 0.1, 2, 2, 2), SLOT.accent, belly, 0, 1.16, -0.165, PIECE.bag)
  S.solid(new THREE.BoxGeometry(0.275, 0.085, 0.108), SLOT.dark, belly, 0, 1.23, -0.165, PIECE.bag)
  S.loft(
    SLOT.dark,
    [
      [0, 0, 0, 0, 0, chest],
      [0, 0.036, 0, 0, 0, chest],
    ],
    20,
    PIECE.bag,
    1,
    (a, [, up]) => {
      const c = Math.cos(a)
      const s = Math.sin(a)
      const y = 1.26 - 0.18 * c + up
      const [w, d, z] = torsoAt(y)
      return [Math.sign(c) * Math.abs(c) ** 0.9 * (w + 0.007), y, z + Math.sign(s) * Math.abs(s) ** 0.9 * (d + 0.007)]
    },
  )

  const first = S.bit.length
  S.loft(
    SLOT.legs,
    [
      [0, 1, 0, 0.142, 0.1, pelvis],
      [0, 0.9, 0, 0.158, 0.114, pelvis],
      [0, 0.87, 0, 0.17, 0.127, pelvis],
      [0, 0.78, 0, 0.186, 0.148, pelvis],
      [0, 0.64, 0, 0.2, 0.166, pelvis],
      [0, 0.55, 0, 0.206, 0.174, pelvis],
    ],
    18,
    PIECE.skirt,
  )
  for (let i = first; i < S.bit.length; i++) hang(S, i, 0.95, 0.3)

  S.loft(
    SLOT.accent,
    [
      [0, 1.545, 0.012, 0.088, 0.1, head],
      [0, 1.565, 0.01, 0.108, 0.128, head],
      [0, 1.62, 0.006, 0.12, 0.142, head],
      [0, 1.69, 0, 0.123, 0.145, head],
      [0, 1.755, -0.004, 0.115, 0.135, head],
      [0, 1.805, -0.006, 0.09, 0.106, head],
      [0, 1.832, -0.006, 0.05, 0.06, head],
      [0, 1.84, -0.006, 0.012, 0.014, head],
    ],
    18,
    PIECE.helmet,
  )
  S.loft(
    SLOT.dark,
    [
      [0, 1.618, 0.018, 0.114, 0.136, head],
      [0, 1.645, 0.016, 0.12, 0.139, head],
      [0, 1.69, 0.012, 0.12, 0.139, head],
      [0, 1.718, 0.006, 0.112, 0.136, head],
    ],
    18,
    PIECE.helmet,
  )
  S.solid(new THREE.BoxGeometry(0.03, 0.006, 0.2), SLOT.white, head, 0, 1.838, -0.006, PIECE.helmet)

  // Built hanging straight down from the right hand, so it points forward once the arm is raised.
  const gx = -0.178
  S.solid(new THREE.BoxGeometry(0.03, 0.2, 0.036), SLOT.dark, 9, gx, 0.7, 0.062, PIECE.gun)
  S.solid(new THREE.BoxGeometry(0.026, 0.04, 0.1), SLOT.dark, 9, gx, 0.785, 0.015, PIECE.gun)
  // These two are held out in front of the right hand, and stand upright once the arm is raised.
  S.solid(new THREE.BoxGeometry(0.068, 0.012, 0.142), SLOT.dark, 9, gx, 0.8, 0.02, PIECE.phone)
  S.solid(new THREE.BoxGeometry(0.058, 0.003, 0.126), SLOT.white, 9, gx, 0.8075, 0.02, PIECE.phone)
  const pole = new THREE.CylinderGeometry(0.008, 0.008, 1.02, 5).rotateX(Math.PI / 2)
  S.solid(pole, SLOT.dark, 9, gx, 0.8, 0.37, PIECE.umbrella)
  const canopy = new THREE.ConeGeometry(0.62, 0.24, 9).rotateX(Math.PI / 2)
  S.solid(canopy, SLOT.accent, 9, gx, 0.8, 0.86, PIECE.umbrella)

  for (let i = 0; i < S.bit.length; i++) S.shade[i] = shadeAt(S, i)
  return S.geometry()
}
