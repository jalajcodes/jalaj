import * as THREE from 'three/webgpu'
import type { CarGeo } from './carbody'
import { Batch } from './geo'
import type { Seat } from './humans'
import type { Spec } from './vehicle'

type P3 = [number, number, number]
const DARK = '#15191b'
const STEEL = '#9aa2a4'
const GLASS = '#10181d'

export type BikeKind = 'scooter' | 'naked' | 'super'

/** Cross-section of a panel: height, half-width and half-height at a point along the bike. */
type Slice = [z: number, y: number, w: number, h: number]

/** A rounded shell through a row of cross-sections, closed at both ends. `box` below 1 squares it off. */
export function shell(slices: Slice[], box = 0.8, x = 0, seg = 14) {
  const pos: number[] = []
  const index: number[] = []
  const ring = ([z, y, w, h]: Slice) => {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2
      const c = Math.cos(a)
      const s = Math.sin(a)
      pos.push(x + Math.sign(c) * Math.abs(c) ** box * w, y + Math.sign(s) * Math.abs(s) ** box * h, z)
    }
  }
  slices.forEach(ring)
  for (let r = 1; r < slices.length; r++)
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg
      const [a, b] = [(r - 1) * seg, r * seg]
      index.push(a + i, a + j, b + j, a + i, b + j, b + i)
    }
  for (const [r, flip] of [
    [0, true],
    [slices.length - 1, false],
  ] as const) {
    const [z, y] = slices[r]
    const at = pos.length / 3
    ring(slices[r])
    pos.push(x, y, z)
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg
      if (flip) index.push(at + seg, at + j, at + i)
      else index.push(at + seg, at + i, at + j)
    }
  }
  const forward = slices[slices.length - 1][0] > slices[0][0]
  if (!forward) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

const UP = new THREE.Vector3(0, 1, 0)
function rod(to: Batch, color: string, a: P3, b: P3, r: number, r1 = r, seg = 8) {
  const p = new THREE.Vector3(...a)
  const d = new THREE.Vector3(...b).sub(p)
  const g = new THREE.CylinderGeometry(r1, r, d.length(), seg)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()))
  to.add(g, color, a[0] + d.x / 2, a[1] + d.y / 2, a[2] + d.z / 2)
}
const pair = (f: (side: number) => void) => [-1, 1].forEach(f)

export const SEATS: Record<BikeKind, Seat> = {
  scooter: { hip: [0.84, -0.3], hands: [0.27, 1.0, 0.3], feet: [0.11, 0.38, 0.2], lean: 0.06 },
  naked: { hip: [0.9, -0.24], hands: [0.33, 1.05, 0.34], feet: [0.17, 0.42, -0.2], lean: 0.3 },
  super: { hip: [0.92, -0.34], hands: [0.27, 0.9, 0.42], feet: [0.17, 0.46, -0.36], lean: 0.72 },
}

function wheels(s: Spec, kind: BikeKind) {
  const tube = kind === 'scooter' ? 0.055 : 0.068
  const ring = (r: number, t: number, seg = 26) => new THREE.TorusGeometry(r, t, 9, seg).rotateY(Math.PI / 2)
  const near = new Batch()
  near.add(ring(s.r - tube, tube), '#17191b')
  const rim = kind === 'super' ? '#c9a13c' : kind === 'naked' ? '#2a2f31' : STEEL
  near.add(
    new THREE.CylinderGeometry(s.r - tube * 1.55, s.r - tube * 1.55, 0.07, 26, 1, true).rotateZ(Math.PI / 2),
    rim,
  )
  near.add(ring(s.r - tube * 1.6, 0.016), rim)
  near.add(new THREE.CylinderGeometry(0.035, 0.035, 0.13, 10).rotateZ(Math.PI / 2), STEEL)
  const reach = s.r - tube * 1.6
  for (let k = 0; k < 5; k++)
    for (const twin of [-0.16, 0.16])
      near.add(
        new THREE.BoxGeometry(0.022, reach, 0.02).translate(0, reach / 2, 0).rotateX((k / 5) * Math.PI * 2 + twin),
        rim,
      )
  pair((side) => near.add(ring(s.r * 0.43, 0.012, 20).scale(0.25, 1, 1), STEEL, side * 0.05))
  const far = new Batch()
  far.add(new THREE.TorusGeometry(s.r - tube, tube, 5, 14).rotateY(Math.PI / 2), '#17191b')
  far.add(new THREE.CylinderGeometry(s.r * 0.66, s.r * 0.66, 0.03, 12).rotateZ(Math.PI / 2), '#565c5e')
  return { wheel: near.geometry(), wheelFar: far.geometry() }
}

/** Builds a motorbike in the same parts as a car, plus a fork that turns with the front wheel. */
export function bikeBody(s: Spec, kind: BikeKind): CarGeo {
  const paint = new Batch()
  const trim = new Batch()
  const head = new Batch()
  const tail = new Batch()
  const fork = new Batch()
  const half = s.base / 2
  const axle = s.r
  const [hx, hy, hz] = SEATS[kind].hands
  const top: P3 = [0, hy - 0.06, hz - 0.02]
  const width = kind === 'scooter' ? 0.075 : 0.1

  pair((side) => {
    rod(
      fork,
      kind === 'super' ? '#c9a13c' : STEEL,
      [side * width, axle, half],
      [side * width, top[1], top[2] - 0.02],
      0.022,
    )
    rod(fork, DARK, [side * width, axle - 0.01, half], [side * width, axle + 0.24, half - 0.1], 0.032, 0.028)
    rod(fork, STEEL, [side * 0.06, hy, hz - 0.02], [side * hx * 0.72, hy + 0.012, hz - 0.01], 0.012)
    rod(fork, DARK, [side * hx * 0.66, hy + 0.01, hz - 0.01], [side * (hx + 0.07), hy, hz - 0.05], 0.018)
    rod(
      fork,
      STEEL,
      [side * hx * 0.72, hy - 0.015, hz + 0.03],
      [side * (hx + 0.06), hy - 0.02, hz + 0.02],
      0.006,
      0.006,
      5,
    )
    const mz = kind === 'super' ? hz + 0.2 : hz + 0.02
    const my = kind === 'super' ? hy + 0.16 : hy + 0.2
    const to = kind === 'super' ? trim : fork
    rod(
      to,
      DARK,
      [side * hx * 0.62, hy + 0.01, kind === 'super' ? hz + 0.24 : hz],
      [side * (hx + 0.06), my, mz],
      0.007,
      0.007,
      5,
    )
    to.add(
      shell(
        [
          [0.02, 0, 0.06, 0.034],
          [-0.012, 0, 0.066, 0.04],
        ],
        0.7,
      ),
      DARK,
      side * (hx + 0.07),
      my + 0.02,
      mz,
    )
  })
  rod(fork, DARK, [-width, top[1], top[2]], [width, top[1], top[2]], 0.03)
  rod(fork, DARK, [-width, top[1] - 0.17, top[2] + 0.06], [width, top[1] - 0.17, top[2] + 0.06], 0.03)
  rod(fork, STEEL, [-width, axle, half], [width, axle, half], 0.018)
  const guard = new THREE.TorusGeometry(s.r + 0.025, 0.05, 6, 14, Math.PI * 0.62).rotateY(Math.PI / 2).scale(1.15, 1, 1)
  fork.add(guard.rotateX(Math.PI * 0.05), DARK, 0, axle, half)

  const plate = (y: number, z: number) => {
    trim.box('#eceade', 0, y, z, 0.17, 0.12, 0.008)
    rod(trim, DARK, [0, y + 0.16, z + 0.16], [0, y + 0.02, z + 0.01], 0.014)
  }
  const signal = (y: number, z: number, x: number) =>
    pair((side) => trim.add(new THREE.SphereGeometry(0.024, 8, 6).scale(1.5, 0.8, 0.9), '#d98222', side * x, y, z))

  if (kind === 'scooter') {
    paint.add(
      shell(
        [
          [0.34, 0.46, 0.17, 0.16],
          [0.4, 0.62, 0.19, 0.26],
          [0.46, 0.7, 0.16, 0.24],
          [0.5, 0.72, 0.1, 0.18],
        ],
        0.65,
      ),
      '#fff',
    )
    paint.add(
      shell(
        [
          [0.3, 0.93, 0.11, 0.05],
          [0.36, 0.95, 0.13, 0.075],
          [0.44, 0.93, 0.09, 0.05],
        ],
        0.8,
      ),
      '#fff',
    )
    head.add(new THREE.SphereGeometry(0.062, 14, 8).scale(1.15, 0.85, 0.4), '#fff', 0, 0.94, 0.43)
    trim.add(
      shell(
        [
          [-0.16, 0.3, 0.15, 0.045],
          [0.1, 0.29, 0.16, 0.04],
          [0.36, 0.36, 0.14, 0.06],
        ],
        0.5,
      ),
      '#2a2f31',
    )
    paint.add(
      shell(
        [
          [-0.84, 0.68, 0.06, 0.05],
          [-0.74, 0.64, 0.13, 0.11],
          [-0.5, 0.58, 0.17, 0.16],
          [-0.24, 0.52, 0.16, 0.2],
          [-0.1, 0.46, 0.13, 0.16],
        ],
        0.75,
      ),
      '#fff',
    )
    trim.add(
      shell(
        [
          [-0.72, 0.77, 0.09, 0.035],
          [-0.5, 0.775, 0.14, 0.05],
          [-0.25, 0.76, 0.13, 0.05],
          [-0.08, 0.73, 0.08, 0.03],
        ],
        0.7,
      ),
      DARK,
    )
    trim.add(
      shell(
        [
          [-0.72, 0.26, 0.09, 0.07],
          [-0.5, 0.3, 0.11, 0.1],
          [-0.25, 0.32, 0.1, 0.08],
        ],
        0.7,
        0.03,
      ),
      '#4a5052',
    )
    rod(trim, STEEL, [-0.13, 0.27, -0.3], [-0.15, 0.32, -0.78], 0.04, 0.048, 12)
    tail.add(new THREE.SphereGeometry(0.05, 10, 6).scale(1.5, 0.7, 0.5), '#fff', 0, 0.68, -0.84)
    signal(0.8, 0.44, 0.15)
    signal(0.66, -0.78, 0.13)
    plate(0.5, -0.9)
  } else {
    const race = kind === 'super'
    // Engine, with cooling fins on its cylinders.
    trim.add(
      shell(
        [
          [-0.2, 0.42, 0.13, 0.12],
          [-0.06, 0.4, 0.17, 0.15],
          [0.16, 0.4, 0.16, 0.13],
          [0.26, 0.43, 0.1, 0.09],
        ],
        0.6,
      ),
      '#3a4042',
    )
    for (let k = 0; k < 5; k++)
      trim.box(k % 2 ? '#5b6264' : '#343a3c', 0, 0.55 + k * 0.032, 0.15 + k * 0.016, 0.3, 0.02, 0.2)
    pair((side) => {
      trim.add(new THREE.CylinderGeometry(0.085, 0.085, 0.03, 16).rotateZ(Math.PI / 2), STEEL, side * 0.17, 0.41, -0.06)
      const beam = race ? STEEL : '#8c2f22'
      rod(trim, beam, [side * 0.07, top[1] - 0.1, top[2] - 0.05], [side * 0.15, 0.56, -0.16], 0.026, 0.03)
      rod(trim, beam, [side * 0.15, 0.56, -0.16], [side * 0.13, 0.4, -0.24], 0.03)
      rod(trim, STEEL, [side * 0.1, 0.42, -0.22], [side * 0.09, axle, -half], 0.03, 0.024)
      rod(trim, '#8f9799', [side * 0.05, 0.62, 0.24], [side * 0.05, 0.34, 0.33], 0.02)
      rod(trim, '#8f9799', [side * 0.05, 0.34, 0.33], [side * 0.05, 0.22, 0.12], 0.02)
      rod(
        trim,
        DARK,
        [side * 0.12, SEATS[kind].feet[1] - 0.07, SEATS[kind].feet[2] + 0.06],
        [side * 0.25, SEATS[kind].feet[1] - 0.07, SEATS[kind].feet[2] + 0.06],
        0.014,
      )
    })
    rod(trim, '#2a2f31', [0, 0.52, -0.16], [0, 0.62, -0.42], 0.03)
    const pipe = race ? 0.46 : 0.34
    rod(trim, '#8f9799', [-0.05, 0.22, 0.1], [-0.14, 0.26, -0.3], 0.026)
    rod(trim, race ? '#6d7476' : STEEL, [-0.15, 0.27, -0.3], [-0.19, pipe, -half - 0.06], 0.045, 0.056, 14)
    rod(trim, DARK, [-0.19, pipe, -half - 0.06], [-0.192, pipe + 0.008, -half - 0.09], 0.05, 0.044, 14)

    paint.add(
      shell(
        race
          ? [
              [-0.16, 0.8, 0.08, 0.06],
              [-0.06, 0.84, 0.13, 0.1],
              [0.12, 0.85, 0.17, 0.13],
              [0.26, 0.82, 0.14, 0.11],
              [0.34, 0.79, 0.08, 0.06],
            ]
          : [
              [-0.14, 0.82, 0.075, 0.05],
              [-0.02, 0.87, 0.125, 0.1],
              [0.14, 0.89, 0.17, 0.13],
              [0.26, 0.87, 0.15, 0.11],
              [0.33, 0.85, 0.08, 0.06],
            ],
        0.85,
      ),
      '#fff',
    )
    trim.add(
      shell(
        [
          [-0.52, race ? 0.9 : 0.84, 0.1, 0.03],
          [-0.34, race ? 0.84 : 0.82, 0.14, 0.04],
          [-0.14, 0.81, 0.09, 0.04],
        ],
        0.7,
      ),
      DARK,
    )
    const rear: Slice[] = race
      ? [
          [-0.94, 1.0, 0.035, 0.025],
          [-0.8, 0.95, 0.085, 0.05],
          [-0.58, 0.87, 0.12, 0.07],
          [-0.34, 0.77, 0.12, 0.07],
          [-0.2, 0.72, 0.1, 0.05],
        ]
      : [
          [-0.84, 0.86, 0.04, 0.03],
          [-0.7, 0.83, 0.09, 0.045],
          [-0.5, 0.78, 0.12, 0.06],
          [-0.26, 0.73, 0.11, 0.06],
        ]
    paint.add(shell(rear, 0.7), '#fff')
    const [rz, ry] = rear[0]
    tail.add(new THREE.BoxGeometry(0.12, 0.032, 0.03), '#fff', 0, ry - 0.02, rz + 0.01)
    signal(ry - 0.07, rz + 0.08, 0.12)
    plate(ry - 0.3, rz - 0.06)

    if (race) {
      // Fairing: a pointed nose with two lamps, side panels down to a belly pan, and a screen.
      paint.add(
        shell(
          [
            [0.3, 0.82, 0.17, 0.16],
            [0.44, 0.84, 0.19, 0.17],
            [0.6, 0.83, 0.16, 0.14],
            [0.74, 0.79, 0.1, 0.09],
            [0.82, 0.76, 0.04, 0.035],
          ],
          0.8,
        ),
        '#fff',
      )
      pair((side) => {
        const panel = shell(
          [
            [-0.14, 0.36, 0.018, 0.12],
            [0.06, 0.42, 0.024, 0.2],
            [0.24, 0.54, 0.028, 0.25],
            [0.42, 0.68, 0.024, 0.16],
            [0.54, 0.76, 0.012, 0.08],
          ],
          0.7,
        )
        paint.add(panel, '#fff', side * 0.19)
        trim.box(DARK, side * 0.212, 0.52, 0.2, 0.012, 0.16, 0.05)
        const lamp = new THREE.SphereGeometry(0.05, 12, 6).scale(1.3, 0.42, 1)
        trim.add(lamp.clone().scale(1.2, 1.35, 0.95), DARK, side * 0.077, 0.805, 0.7)
        head.add(lamp, '#fff', side * 0.077, 0.805, 0.716)
      })
      paint.add(
        shell(
          [
            [-0.2, 0.25, 0.1, 0.03],
            [0.1, 0.22, 0.15, 0.045],
            [0.34, 0.28, 0.1, 0.05],
          ],
          0.7,
        ),
        '#fff',
      )
      trim.add(
        shell(
          [
            [0.38, 1.03, 0.1, 0.05],
            [0.5, 0.99, 0.125, 0.06],
            [0.64, 0.89, 0.09, 0.05],
            [0.7, 0.85, 0.05, 0.02],
          ],
          0.9,
        ),
        GLASS,
      )
    } else {
      rod(fork, DARK, [0, 0.9, 0.36], [0, 0.9, 0.5], 0.1, 0.1, 18)
      fork.add(new THREE.TorusGeometry(0.1, 0.012, 6, 20), STEEL, 0, 0.9, 0.5)
      head.add(new THREE.SphereGeometry(0.09, 16, 8).scale(1, 1, 0.3), '#fff', 0, 0.9, 0.5)
      fork.add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 14).rotateX(0.9), DARK, 0, 1.06, 0.36)
      trim.add(
        shell(
          [
            [0.2, 0.62, 0.15, 0.1],
            [0.26, 0.62, 0.16, 0.11],
          ],
          0.5,
        ),
        '#22272a',
      )
      signal(0.84, 0.4, 0.17)
    }
  }

  const out: CarGeo = {
    paint: paint.geometry(),
    trim: trim.geometry(),
    head: head.geometry(),
    tail: tail.geometry(),
    fork: fork.geometry(),
    ...wheels(s, kind),
  }
  out.paint.deleteAttribute('color')
  return out
}
