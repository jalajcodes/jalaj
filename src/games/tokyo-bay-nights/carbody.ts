import * as THREE from 'three/webgpu'
import { clamp, lerp } from './core'
import { Batch } from './geo'
import type { Spec } from './vehicle'

type P3 = [number, number, number]
const SILL = 0.27
const GLASS = '#10181d'
const DARK = '#15191b'
const CHROME = '#aab1b2'

const table = (pts: [number, number][], z: number) => {
  if (z <= pts[0][0]) return pts[0][1]
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]]
    if (z <= b[0]) return lerp(a[1], b[1], (z - a[0]) / Math.max(1e-6, b[0] - a[0]))
  }
  return pts[pts.length - 1][1]
}
/** Rounds the corners off a profile by averaging it over a short stretch either side. */
const soft = (pts: [number, number][], z: number, w: number) => {
  let t = 0
  for (let i = -4; i <= 4; i++) t += table(pts, z + (i / 4) * w)
  return t / 9
}

/** Half-width across the body side, by height from the sill (0) to the deck (1). */
const SIDE: [number, number][] = [
  [0, 0.955],
  [0.12, 0.985],
  [0.42, 1],
  [0.72, 0.985],
  [0.86, 0.95],
  [0.95, 0.885],
  [1, 0.79],
]

export interface CarGeo {
  paint: THREE.BufferGeometry
  trim: THREE.BufferGeometry
  head: THREE.BufferGeometry
  tail: THREE.BufferGeometry
  wheel: THREE.BufferGeometry
  /** Plain wheel for cars too far away to show spokes. */
  wheelFar: THREE.BufferGeometry
  /** Motorbikes only: everything that turns with the front wheel. */
  fork?: THREE.BufferGeometry
  doors?: Doors
}

/** Front doors, built around their hinges. They are only drawn while somebody is getting in or out. */
export interface Doors {
  /** Left door first. */
  sides: { paint: THREE.BufferGeometry; trim: THREE.BufferGeometry; hinge: P3 }[]
  /** The dark opening behind a door. */
  gaps: THREE.BufferGeometry[]
  /** How far along the car the door's free edge is. */
  rear: number
  handle: number
}

/** Triangles from a grid of points, all turned to face away from the middle of the car. */
function sheet(rows: P3[][], middle: P3) {
  const n = rows[0].length
  const pos = rows.flat(2)
  const index: number[] = []
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const m = new THREE.Vector3(...middle)
  const face = (i: number, j: number, k: number) => {
    a.fromArray(pos, i * 3)
    b.fromArray(pos, j * 3)
    c.fromArray(pos, k * 3)
    const at = a.clone().add(b).add(c).divideScalar(3)
    const out = b.sub(a).cross(c.sub(a))
    m.z = clamp(at.z, -1.2, 1.2)
    if (out.dot(at.sub(m)) < 0) index.push(i, k, j)
    else index.push(i, j, k)
  }
  for (let r = 1; r < rows.length; r++)
    for (let i = 1; i < n; i++) {
      const p = (r - 1) * n + i - 1
      face(p, p + 1, p + n)
      face(p + 1, p + n + 1, p + n)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/** Splits a sheet in two, one grid cell at a time, while keeping the shading continuous across the cut. */
function split(g: THREE.BufferGeometry, second: (x: number, y: number, z: number) => boolean) {
  const flat = g.toNonIndexed()
  const p = flat.attributes.position.array
  const nrm = flat.attributes.normal.array
  const out = [0, 1].map(() => ({ p: [] as number[], n: [] as number[] }))
  for (let i = 0; i < p.length; i += 18) {
    const mid = (k: number) => [0, 3, 6, 9, 12, 15].reduce((t, c) => t + p[i + c + k], 0) / 6
    const o = out[second(mid(0), mid(1), mid(2)) ? 1 : 0]
    for (let k = 0; k < 18; k++) {
      o.p.push(p[i + k])
      o.n.push(nrm[i + k])
    }
  }
  return out.map((o) => {
    const part = new THREE.BufferGeometry()
    part.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3))
    part.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3))
    return part
  })
}

export function carBody(s: Spec): CarGeo {
  const front = s.L / 2
  const half = s.W / 2
  const boxy = s.id === 'van' || s.id === 'kei'
  const sporty = !!s.sporty
  const R = s.r + 0.065
  const axles = [s.base / 2, -s.base / 2]
  const nose = boxy ? 0.3 : 0.52
  const rear = boxy ? 0.16 : 0.34

  /** 0 on the straight part of the car, 1 at the very tip. */
  const end = (z: number) => (z > 0 ? clamp((z - front + nose) / nose, 0, 1) : clamp((-z - front + rear) / rear, 0, 1))
  const plan = (z: number) => {
    const tip = z > 0 ? (boxy ? 0.8 : sporty ? 0.68 : 0.76) : boxy ? 0.9 : 0.8
    let w = tip + (1 - tip) * Math.sqrt(1 - end(z) ** 2)
    for (const a of axles) w += (sporty ? 0.035 : 0.014) * Math.exp(-(((z - a) / (R * 1.15)) ** 2))
    return half * w
  }
  const spine = (z: number) => soft(s.body, z, 0.16) + (z > 0 ? 0.05 : 0.02) * end(z) - 0.05 * end(z) ** 4
  /** The deck at the sides, which rises into a wing wherever the bonnet is lower than the wheel beneath it. */
  const deck = (z: number) => {
    const y = spine(z)
    let up = 0
    for (const a of axles) {
      const need = s.r + R + 0.055 - Math.min(spine(a), spine(a + 0.2))
      if (need > 0) up = Math.max(up, need * Math.exp(-Math.pow(Math.abs(z - a) / (R * 1.35), 4)))
    }
    return y + up
  }
  const lower = (z: number) => {
    let y = SILL + 0.06 * end(z) ** 2
    for (const a of axles) {
      const d = R * R - (z - a) ** 2
      if (d > 0) y = Math.max(y, s.r + Math.sqrt(d))
    }
    return y
  }
  const sideX = (z: number, y: number) => plan(z) * table(SIDE, clamp((y - SILL) / (deck(z) - SILL), 0, 1))

  const stops = new Set<number>()
  for (let i = 0; i <= 9; i++) {
    const t = Math.sin((i / 9) * (Math.PI / 2))
    stops.add(front - nose + nose * t)
    stops.add(-front + rear - rear * t)
  }
  for (const a of axles) for (let i = 0; i <= 12; i++) stops.add(a - R * Math.cos((i / 12) * Math.PI))
  for (let z = -front; z < front; z += 0.16) if (![...stops].some((q) => Math.abs(q - z) < 0.05)) stops.add(z)
  const zs = [...stops].filter((z) => Math.abs(z) <= front + 1e-6).sort((a, b) => a - b)

  const ACROSS = [0, 0.14, 0.34, 0.56, 0.74, 0.86, 0.94, 1]
  const section = (z: number): P3[] => {
    const lo = lower(z)
    const hi = deck(z)
    const w = plan(z)
    const one: P3[] = ACROSS.map((t) => {
      const y = lerp(lo, hi, t)
      return [sideX(z, y), y, z]
    })
    const crown = 0.035 * (1 - end(z))
    const mid = spine(z)
    one.push([w * 0.52, lerp(mid, hi, 0.25) + crown * 0.65, z], [w * 0.25, mid + crown * 0.95, z], [0, mid + crown, z])
    return [
      ...one,
      ...one
        .slice(0, -1)
        .reverse()
        .map(([x, y, k]): P3 => [-x, y, k]),
    ]
  }

  const paint = new Batch()
  const trim = new Batch()
  const head = new Batch()
  const tail = new Batch()
  paint.add(sheet(zs.map(section), [0, 0.55, 0]), '#fff')

  for (const [z, d] of [
    [front, 1],
    [-front, -1],
  ]) {
    const ring = section(z)
    const top = ring[ring.length >> 1][1]
    ring.push(ring[0])
    const rim = ring.map(([x, y]): P3 => [x, y, z])
    const core = ring.map(([x, y]): P3 => [x * 0.6, lerp(0.5, y, 0.6), z + d * 0.025])
    const mid = ring.map((): P3 => [0, (top + SILL) / 2, z + d * 0.03])
    paint.add(sheet([rim, core, mid], [0, 0.5, 0]), '#fff')
  }

  /** A piece laid over the body side, following its curve. */
  const patch = (
    to: Batch,
    color: string,
    z0: number,
    z1: number,
    y0: (z: number) => number,
    y1: (z: number) => number,
    lift = 0.006,
    nz = 8,
  ) => {
    for (const side of [-1, 1]) {
      const rows = Array.from({ length: nz + 1 }, (_, i) => {
        const t = i / nz
        const z = lerp(z0, z1, Math.abs(z1) > front - 0.1 ? Math.sin((t * Math.PI) / 2) : t)
        return Array.from({ length: 5 }, (_, k): P3 => {
          const y = lerp(y0(z), y1(z), k / 4)
          return [side * (sideX(z, y) + lift), y, z + Math.sign(z) * lift * end(z) * 1.5]
        })
      })
      to.add(sheet(rows, [0, 0.5, 0]), color)
    }
  }
  const level = (f: number) => (z: number) => lerp(SILL, deck(z), f)

  const lampZ = front - 0.012
  // Headlights: a dark lens that narrows as it sweeps back, with two bulbs and a thin running light inside.
  const lensBack = front - (boxy ? 0.24 : nose * 0.84)
  const along = (z: number) => clamp((z - lensBack) / (lampZ - lensBack), 0, 1)
  const lensTop = (z: number) => lerp(SILL, deck(z), boxy ? 0.8 : lerp(0.86, 0.83, along(z)))
  const lensLow = (z: number) => lerp(SILL, deck(z), boxy ? 0.56 : lerp(0.83, 0.6, along(z) ** 0.6))
  patch(trim, '#101519', lensBack, lampZ, lensLow, lensTop, 0.006, 10)
  patch(
    head,
    '#fff',
    lerp(lensBack, lampZ, 0.12),
    lampZ - 0.004,
    (z) => lensTop(z) - 0.024,
    (z) => lensTop(z) - 0.01,
    0.011,
    10,
  )
  for (const side of [-1, 1])
    for (const t of boxy ? [0.72] : [0.62, 0.9]) {
      const z = lerp(lensBack, lampZ, t)
      const [y0, y1] = [lensLow(z), lensTop(z) - 0.024]
      const size = Math.min(boxy ? 0.07 : 0.042, (y1 - y0) * 0.42)
      const at = [side * sideX(z, (y0 + y1) / 2), (y0 + y1) / 2, z] as const
      trim.add(new THREE.SphereGeometry(size * 1.25, 10, 6).scale(0.55, 1, 0.55), CHROME, ...at)
      head.add(new THREE.SphereGeometry(size, 10, 6).scale(0.75, 0.9, 0.75), '#fff', ...at)
    }
  if (boxy) patch(tail, '#fff', -front + 0.1, -front + 0.008, level(0.5), level(0.92), 0.008)
  else patch(tail, '#fff', -front + rear * 0.8, -front + 0.01, level(0.66), level(0.85), 0.008)
  const tailY = lerp(SILL, deck(-front), boxy ? 0.7 : 0.755)
  const noseY = deck(front)
  const capF = plan(front)
  const capR = plan(-front)
  if (!boxy)
    for (const side of [-1, 1]) tail.box('#fff', side * capR * 0.75, tailY, -front - 0.012, capR * 0.44, 0.1, 0.03)
  if (sporty) tail.box('#fff', 0, tailY, -front - 0.026, capR * 1.1, 0.025, 0.02)

  const grille = (y: number, w: number, h: number) => {
    trim.box(DARK, 0, y, front + 0.022, w, h, 0.03)
    for (let k = 1; k < 3; k++) trim.box('#343b3e', 0, y - h / 2 + (h * k) / 3, front + 0.04, w * 0.96, 0.012, 0.01)
  }
  grille(lerp(SILL, noseY, 0.72), capF * (sporty ? 0.7 : 1.05), 0.09)
  trim.box(DARK, 0, SILL + 0.09, front + 0.012, capF * 1.4, 0.1, 0.05)
  trim.box(DARK, 0, SILL + 0.08, -front + 0.005, capR * 1.3, 0.11, 0.05)
  trim.box('#eceade', 0, lerp(SILL, noseY, 0.42), front + 0.04, 0.33, 0.13, 0.012)
  trim.box('#eceade', 0, lerp(SILL, deck(-front), 0.46), -front - 0.04, 0.33, 0.15, 0.012)
  for (const side of sporty ? [-1, 1] : [-1])
    trim.add(
      new THREE.CylinderGeometry(0.04, 0.04, 0.12, 10).rotateX(Math.PI / 2),
      CHROME,
      side * half * 0.5,
      0.29,
      -front,
    )

  const under = s.base / 2 + R
  const lid0 = Math.min(0.62, spine(under) - 0.07, spine(-under) - 0.07)
  trim.box('#0c0f10', 0, (0.27 + lid0) / 2, 0, s.W - 0.56, lid0 - 0.27, under * 2)
  trim.box(DARK, 0, 0.27, 0, s.W - 0.34, 0.06, s.base - 2 * R)
  for (const a of axles)
    for (const side of [-1, 1]) {
      const lip = new THREE.TorusGeometry(R, 0.017, 5, 20, Math.PI).rotateY(Math.PI / 2)
      trim.add(lip, '#1c2123', side * (sideX(a, s.r + R * 0.7) - 0.004), s.r, a)
      const well = new THREE.CylinderGeometry(R, R, 0.3, 16, 1, true, 0, Math.PI).rotateZ(Math.PI / 2)
      const ix = well.index!
      for (let i = 0; i < ix.count; i += 3) {
        const t = ix.getX(i)
        ix.setX(i, ix.getX(i + 1))
        ix.setX(i + 1, t)
      }
      trim.add(well, '#0b0d0e', side * (half - 0.17), s.r, a)
    }

  // Cabin: one surface, with the roof and pillars painted and everything else glass.
  const [c0, c1, c2, c3] = s.cabin
  const belt = (z: number) => lerp(c0[1], c3[1], clamp((z - c0[0]) / (c3[0] - c0[0]), 0, 1)) - 0.01
  const roof = Math.max(c1[1], c2[1])
  const lid = (z: number) => Math.max(belt(z) + 0.004, soft(s.cabin, z, boxy ? 0.1 : 0.2))
  const wide = half - (boxy ? 0.05 : 0.09)
  const cz: number[] = []
  const reach = boxy ? 0.06 : 0.14
  for (let i = 0; i <= 34; i++) cz.push(lerp(c0[0] - reach, c3[0] + reach, i / 34))
  const cabin = sheet(
    cz.map((z) => {
      const b = belt(z)
      const h = lid(z) - b
      const lean = (y: number) =>
        Math.min(wide, plan(clamp(z, -front, front)) - 0.03) *
        (1 - s.taper * clamp((y - b) / (roof - b), 0, 1)) *
        (z > c3[0] - 0.5 ? 1 - 0.1 * clamp((z - c3[0] + 0.5) / 0.6, 0, 1) ** 2 : 1)
      const rail = Math.max(b + h * 0.35, b + h - 0.075)
      const w = lean(b + h)
      const one: P3[] = [
        [lean(b), b - 0.06, z],
        [lean(b), b, z],
        [lean(lerp(b, rail, 0.5)) + 0.006, lerp(b, rail, 0.5), z],
        [lean(rail), rail, z],
        [w * 0.985, b + h * 0.985 - 0.018 * Math.min(1, h * 4), z],
        [w * 0.94, b + h - 0.004, z],
        [w * 0.86, b + h + 0.008, z],
        [w * 0.45, b + h + 0.026, z],
        [0, b + h + 0.032, z],
      ]
      return [
        ...one,
        ...one
          .slice(0, -1)
          .reverse()
          .map(([x, y, k]): P3 => [-x, y, k]),
      ]
    }),
    [0, 0.8, 0],
  )
  const doors = boxy ? c2[0] - 0.95 : (c1[0] + c2[0]) / 2 - 0.1
  const [glass, shell] = split(cabin, (x, y, z) => {
    const b = belt(z)
    const top = lid(z)
    const w = wide * (1 - s.taper * clamp((top - b) / (roof - b), 0, 1))
    if (top - b < 0.03) return true
    if (y > top - 0.075 && Math.abs(x) > w * 0.87) return true
    if (y > top - 0.02) return z > c1[0] - 0.02 && z < c2[0] + 0.02
    if (s.id === 'van' && z < doors - 0.1) return true
    return z < lerp(c0[0], c1[0], 0.55) + 0.1 && Math.abs(x) > w * 0.8
  })
  paint.add(shell, '#fff')
  trim.add(glass, GLASS)
  for (const side of [-1, 1]) {
    const b = belt(doors)
    const t = lid(doors) - 0.05
    const pillar = new THREE.BoxGeometry(0.02, t - b, 0.075)
    const lean = Math.atan2(wide * s.taper, roof - b)
    pillar.rotateZ(side * lean)
    trim.add(pillar, DARK, side * (wide * (1 - (s.taper * (t - b)) / 2 / (roof - b)) + 0.006), (b + t) / 2, doors)
  }

  // Panel gaps and handles.
  const line = (z: number, y0: number, y1: number) =>
    patch(
      trim,
      '#23282a',
      z - 0.006,
      z + 0.006,
      () => y0,
      () => y1,
      0.002,
      1,
    )
  const doorFront = Math.min(c3[0] - 0.3, axles[0] - R - 0.05)
  const doorBack = Math.max(boxy ? doors - 0.05 : c1[0] - 0.2, axles[1] + R + 0.04)
  for (const z of sporty || boxy ? [doorFront, doorBack] : [doorFront, doors, doorBack])
    line(z, SILL + 0.06, belt(z) - 0.05)
  for (const z of sporty ? [doorBack + 0.22] : [doors + 0.2, doorBack + 0.24])
    patch(
      trim,
      sporty ? DARK : CHROME,
      z - 0.09,
      z + 0.09,
      () => belt(z) - 0.15,
      () => belt(z) - 0.12,
      0.014,
      2,
    )
  patch(
    trim,
    DARK,
    axles[1] + R + 0.02,
    axles[0] - R - 0.02,
    () => SILL,
    () => SILL + 0.06,
    0.006,
    4,
  )

  for (const side of [-1, 1]) {
    const z = c3[0] - 0.36
    const g = new THREE.SphereGeometry(sporty ? 0.075 : 0.085, 12, 8).scale(1, 0.66, 0.7)
    paint.add(g, '#fff', side * (half + 0.045), belt(z) + 0.085, z)
    trim.box(DARK, side * (half - 0.03), belt(z) + 0.045, z, 0.14, 0.03, 0.05)
  }

  if (s.id === 'police') {
    patch(
      trim,
      '#15191c',
      axles[1] + R + 0.03,
      axles[0] - R - 0.03,
      () => SILL + 0.07,
      (z) => belt(z) - 0.17,
      0.004,
      6,
    )
    trim.box('#e9ebe8', 0, roof + 0.1, -0.3, 1.2, 0.07, 0.26)
  }
  if (s.id === 'taxi') {
    trim.add(new THREE.CapsuleGeometry(0.1, 0.34, 4, 10).rotateZ(Math.PI / 2), '#f6ecc9', 0, roof + 0.12, -0.25)
    patch(
      trim,
      '#f1efe6',
      axles[1] + R + 0.03,
      axles[0] - R - 0.03,
      () => 0.6,
      () => 0.66,
      0.004,
      6,
    )
  }
  if (s.wing) {
    const y = deck(-front + 0.25) + s.wing
    const span = s.W - 0.34
    const wing = new THREE.CapsuleGeometry(0.15, span - 0.3, 4, 12).rotateZ(Math.PI / 2).scale(1, 0.24, 1)
    paint.add(wing.rotateX(-0.1), '#fff', 0, y, -front + 0.22)
    for (const side of [-1, 1]) {
      trim.box(DARK, side * 0.5, y - s.wing / 2 - 0.02, -front + 0.25, 0.04, s.wing + 0.05, 0.16)
      paint.box('#fff', side * (span / 2), y - 0.02, -front + 0.22, 0.025, 0.12, 0.3)
    }
  }
  if (sporty) {
    trim.box(DARK, 0, SILL + 0.005, front - 0.09, capF * 1.5, 0.025, 0.24)
  }

  if (s.stripe)
    for (const x of [-0.2, 0.2])
      for (const [z0, z1, top] of [
        [c3[0] + 0.12, front - 0.12, spine],
        [c1[0], c2[0], (z: number) => lid(z) - 0.003],
        [-front + 0.05, c0[0] - 0.12, spine],
      ] as [number, number, (z: number) => number][]) {
        const rows = Array.from({ length: 13 }, (_, i) => {
          const z = lerp(z0, z1, i / 12)
          return [-0.11, 0.11].map((w): P3 => [x + w, top(z) + 0.037, z])
        })
        trim.add(sheet(rows, [0, 0.3, 0]), s.stripe)
      }

  const wheel = new Batch()
  const turned = (pts: [number, number][], seg: number) =>
    new THREE.LatheGeometry(
      pts.map(([r, x]) => new THREE.Vector2(r * s.r, x)),
      seg,
    ).rotateZ(Math.PI / 2)
  wheel.add(
    turned(
      [
        [0.68, 0.1],
        [0.9, 0.115],
        [0.98, 0.095],
        [1, 0.05],
        [1, -0.05],
        [0.98, -0.095],
        [0.9, -0.115],
        [0.68, -0.1],
      ].reverse() as [number, number][],
      20,
    ),
    '#17191b',
  )
  for (const side of [-1, 1]) {
    const flip = (g: THREE.BufferGeometry) => (side < 0 ? g.rotateY(Math.PI) : g)
    wheel.add(
      flip(
        turned(
          [
            [0.7, 0.112],
            [0.62, 0.105],
            [0.6, 0.05],
          ],
          20,
        ).rotateY(Math.PI),
      ),
      CHROME,
    )
    wheel.add(new THREE.CircleGeometry(s.r * 0.62, 14).rotateY((side * Math.PI) / 2), '#2a2f31', side * 0.052)
    wheel.add(new THREE.CylinderGeometry(s.r * 0.15, s.r * 0.17, 0.05, 8).rotateZ(Math.PI / 2), CHROME, side * 0.085)
    for (let k = 0; k < 5; k++)
      for (const twin of sporty ? [-0.13, 0.13] : [0]) {
        const spoke = new THREE.BoxGeometry(0.03, s.r * 0.52, s.r * (sporty ? 0.09 : 0.2)).translate(
          side * 0.082,
          s.r * 0.37,
          0,
        )
        wheel.add(spoke.rotateX((k / 5) * Math.PI * 2 + twin), CHROME)
      }
  }

  const far = new Batch()
  far.add(new THREE.CylinderGeometry(s.r, s.r, 0.22, 12).rotateZ(Math.PI / 2), '#17191b')
  for (const side of [-1, 1])
    far.add(new THREE.CircleGeometry(s.r * 0.62, 10).rotateY((side * Math.PI) / 2), '#7d8485', side * 0.112)

  /** A curved panel with some thickness, from rows of points running up its outer face. */
  const slab = (rows: P3[][], thick: number, side: number) => {
    const loop = rows.map((r) => {
      const inner = [...r].reverse().map(([x, y, z]): P3 => [x - side * thick, y, z])
      return [...r, ...inner, r[0]]
    })
    const flat = (r: P3[]) => {
      const n = r.length
      const mid = [0, 1, 2].map((k) => r.reduce((t, p) => t + p[k], 0) / n) as P3
      return r.map(() => mid)
    }
    const all = [flat(loop[0]), ...loop, flat(loop[loop.length - 1])]
    return sheet(all, [all[0][0][0], (rows[0][0][1] + rows[0][rows[0].length - 1][1]) / 2, 0])
  }
  const doorRear = sporty || boxy ? doorBack : doors
  const cells = 10
  const along2 = (i: number, inset = 0) => lerp(doorRear + inset, doorFront - inset, i / cells)
  const paneX = (z: number, y: number) => wide * (1 - s.taper * clamp((y - belt(z)) / (roof - belt(z)), 0, 1)) + 0.008
  const paneTop = (z: number) => Math.max(belt(z) + 0.015, lid(z) - 0.06)
  const doorSet: Doors = {
    rear: doorRear,
    handle: belt(doorRear + 0.2) - 0.13,
    gaps: [1, -1].map((side) => {
      const b = new Batch()
      const low = Array.from({ length: cells + 1 }, (_, i) => {
        const z = along2(i)
        return Array.from({ length: 6 }, (_, k): P3 => {
          const y = lerp(SILL + 0.07, belt(z) - 0.02, k / 5)
          return [side * (sideX(z, y) + 0.009), y, z]
        })
      })
      const high = Array.from({ length: cells + 1 }, (_, i) => {
        const z = along2(i, 0.05)
        return [belt(z) - 0.03, lerp(belt(z), paneTop(z), 0.5), paneTop(z)].map((y): P3 => [side * paneX(z, y), y, z])
      })
      return b
        .add(sheet(low, [0, 0.5, 0]), '#050607')
        .add(sheet(high, [0, 0.8, 0]), '#050607')
        .geometry()
    }),
    sides: [1, -1].map((side) => {
      const hinge: P3 = [side * (sideX(doorFront, 0.6) - 0.01), 0, doorFront]
      const p = new Batch()
      const t = new Batch()
      const rows = Array.from({ length: cells + 1 }, (_, i) => {
        const z = along2(i)
        return Array.from({ length: 8 }, (_, k): P3 => {
          const y = lerp(SILL + 0.07, belt(z) - 0.015, k / 7)
          return [side * (sideX(z, y) + 0.012), y, z]
        })
      })
      p.add(slab(rows, 0.06, side), '#fff')
      const lining = rows.map((r) => r.slice(1, -1).map(([x, y, z]): P3 => [x - side * 0.066, y, z]))
      t.add(slab(lining, 0.02, side), '#2a2f31')
      const pane = Array.from({ length: cells + 1 }, (_, i) => {
        const z = along2(i, 0.05)
        return [0, 0.5, 1].map((k): P3 => {
          const y = lerp(belt(z) - 0.03, paneTop(z), k)
          return [side * (paneX(z, y) + 0.004), y, z]
        })
      })
      t.add(slab(pane, 0.02, side), GLASS)
      const hz = doorRear + 0.2
      t.box(sporty ? DARK : CHROME, side * (sideX(hz, belt(hz) - 0.13) + 0.024), belt(hz) - 0.135, hz, 0.02, 0.03, 0.18)
      return {
        hinge,
        paint: p.geometry().translate(-hinge[0], 0, -hinge[2]),
        trim: t.geometry().translate(-hinge[0], 0, -hinge[2]),
      }
    }),
  }
  for (const d of doorSet.sides) d.paint.deleteAttribute('color')

  const out: CarGeo = {
    doors: doorSet,
    paint: paint.geometry(),
    trim: trim.geometry(),
    head: head.geometry(),
    tail: tail.geometry(),
    wheel: wheel.geometry(),
    wheelFar: far.geometry(),
  }
  out.paint.deleteAttribute('color')
  return out
}
