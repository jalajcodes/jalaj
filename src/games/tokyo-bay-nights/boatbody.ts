import * as THREE from 'three/webgpu'
import { shell } from './bikebody'
import type { CarGeo } from './carbody'
import { Batch } from './geo'
import type { Seat } from './humans'
import type { Spec } from './vehicle'

export type BoatKind = 'runabout' | 'jetski' | 'trawler'

const DARK = '#15191b'
const STEEL = '#9aa2a4'
const GLASS = '#10181d'
const CREAM = '#e9e2d0'
const WOOD = '#8a5f3c'

export const HELMS: Record<BoatKind, Seat> = {
  runabout: { hip: [1.3, -0.35], hands: [0.17, 1.62, 0.12], feet: [0.14, 1.0, 0.2], lean: 0 },
  jetski: { hip: [0.98, -0.35], hands: [0.3, 1.16, 0.28], feet: [0.3, 0.58, -0.05], lean: 0.25 },
  trawler: { hip: [2.3, -1.5], hands: [0.17, 2.5, -1.05], feet: [0.14, 1.75, -1], lean: 0 },
}

const slab = (w: number, h: number, d: number, tilt: number) => new THREE.BoxGeometry(w, h, d).rotateX(tilt)

const BUILD: Record<BoatKind, (paint: Batch, trim: Batch) => void> = {
  runabout(paint, trim) {
    paint.add(
      shell(
        [
          [-3.1, 0.58, 1.0, 0.44],
          [-1, 0.58, 1.14, 0.5],
          [1.1, 0.64, 1.0, 0.47],
          [2.4, 0.78, 0.56, 0.35],
          [3.2, 0.94, 0.08, 0.14],
        ],
        0.55,
      ),
      '#fff',
    )
    trim.box(WOOD, 0, 1.07, -1.1, 1.7, 0.06, 3.4)
    for (const s of [-1, 1]) {
      trim.box(CREAM, s * 0.98, 1.16, -1.1, 0.16, 0.22, 3.6)
      trim.box(CREAM, s * 0.45, 1.24, -0.45, 0.56, 0.24, 0.56)
      trim.add(slab(0.56, 0.6, 0.12, -0.15), CREAM, s * 0.45, 1.56, -0.76)
    }
    trim.box(CREAM, 0, 1.26, -2.25, 1.7, 0.3, 0.6)
    trim.box(DARK, 0, 1.28, 0.42, 1.6, 0.36, 0.3)
    trim.add(slab(1.7, 0.5, 0.05, -0.55), GLASS, 0, 1.62, 0.5)
    trim.add(new THREE.TorusGeometry(0.17, 0.02, 6, 18), DARK, 0, 1.6, 0.16)
    trim.box('#24282b', 0, 1.2, -3.28, 0.5, 0.75, 0.5)
    trim.box(STEEL, 0, 0.5, -3.3, 0.16, 0.9, 0.24)
  },
  jetski(paint, trim) {
    paint.add(
      shell(
        [
          [-1.45, 0.42, 0.46, 0.26],
          [-0.3, 0.44, 0.54, 0.3],
          [0.7, 0.52, 0.44, 0.3],
          [1.5, 0.66, 0.08, 0.1],
        ],
        0.6,
      ),
      '#fff',
    )
    paint.add(
      shell([
        [0.0, 0.78, 0.2, 0.2],
        [0.5, 0.86, 0.26, 0.22],
        [1.05, 0.72, 0.1, 0.1],
      ]),
      '#fff',
    )
    trim.add(
      shell([
        [-1.1, 0.82, 0.14, 0.12],
        [-0.5, 0.86, 0.19, 0.13],
        [0.1, 0.9, 0.12, 0.1],
      ]),
      DARK,
    )
    trim.box(DARK, 0, 1.13, 0.3, 0.72, 0.05, 0.06)
    trim.box(DARK, 0, 1.03, 0.34, 0.1, 0.2, 0.1)
    for (const s of [-1, 1]) trim.box('#2b3033', s * 0.33, 0.7, -0.4, 0.22, 0.05, 1.3)
  },
  trawler(paint, trim) {
    paint.add(
      shell(
        [
          [-4.4, 0.95, 1.35, 0.7],
          [-1.5, 0.9, 1.6, 0.75],
          [2, 1.0, 1.4, 0.75],
          [3.8, 1.3, 0.6, 0.55],
          [4.6, 1.6, 0.1, 0.2],
        ],
        0.5,
      ),
      '#fff',
    )
    trim.box(WOOD, 0, 1.66, -1.1, 2.5, 0.08, 5.6)
    trim.box(CREAM, 0, 1.95, -1.85, 0.7, 0.5, 0.6)
    for (const s of [-1, 1]) {
      trim.box(CREAM, s * 1.4, 1.9, -0.9, 0.12, 0.42, 6.6)
      for (const z of [-2.35, -0.55]) trim.box(CREAM, s * 0.95, 2.55, z, 0.14, 1.8, 0.14)
      trim.box(CREAM, s * 0.98, 2.0, -1.45, 0.08, 0.7, 1.9)
    }
    trim.box(CREAM, 0, 2.0, -0.55, 2, 0.7, 0.1)
    trim.box('#b3392c', 0, 3.5, -1.45, 2.4, 0.14, 2.4)
    trim.cyl(STEEL, 0, 4.4, -1.9, 0.05, 0.07, 1.8, 8)
    trim.cyl(STEEL, 0, 2.9, 2.2, 0.06, 0.09, 2.6, 8)
    trim.box('#2a7e86', 0.4, 1.95, 1.2, 1.1, 0.5, 0.9)
    trim.box('#d8a23a', -0.6, 1.85, 1.5, 0.7, 0.32, 0.7)
  },
}

export function boatBody(s: Spec, kind: BoatKind): CarGeo {
  const paint = new Batch()
  const trim = new Batch()
  BUILD[kind](paint, trim)
  const lamp = (z: number, y: number) =>
    new Batch()
      .box('#fff', -s.W * 0.14, y, z, 0.14, 0.09, 0.08)
      .box('#fff', s.W * 0.14, y, z, 0.14, 0.09, 0.08)
      .geometry()
  const none = new THREE.BufferGeometry()
  return {
    paint: paint.geometry(),
    trim: trim.geometry(),
    head: lamp(s.L * 0.4, kind === 'trawler' ? 1.75 : kind === 'jetski' ? 0.72 : 1.02),
    tail: lamp(-s.L * 0.485, kind === 'trawler' ? 1.2 : 0.7),
    wheel: none,
    wheelFar: none,
  }
}
