// The race tracks. The Worker imports this to check posted laps, so it must not depend on three.js or the page.

export type Corner = [x: number, z: number, radius: number]
export interface Track {
  id: string
  name: string
  /** Start and finish. */
  line: { x: number; z: number }
  /** The quickest lap worth believing, and the least distance a lap can cover with its bends cut. */
  minMs: number
  metres: number
  /** Bends of a street track, in driving order from the line. Every lap has to pass them all. */
  corners: Corner[]
}

export const TRACKS: Track[] = [
  // 2,330 m from a standing start. The quickest car tops out at 63 m/s.
  { id: 'loop', name: 'Bay Loop', line: { x: 55, z: 498 }, minMs: 38_000, metres: 2000, corners: [] },
  {
    id: 'neon',
    name: 'Neon Circuit',
    line: { x: -80, z: 110 },
    minMs: 30_000,
    metres: 1050,
    corners: [
      [-80, -240, 10],
      [0, -240, 10],
      [0, -80, 10],
      [80, -80, 10],
      [80, 160, 10],
      [0, 160, 10],
      [0, 240, 10],
      [-80, 240, 10],
    ],
  },
  {
    id: 'docks',
    name: 'Kita Docks',
    line: { x: 336, z: -140 },
    minMs: 32_000,
    metres: 1250,
    corners: [
      [336, 240, 12],
      [240, 240, 10],
      [240, 80, 10],
      [80, 80, 10],
      [80, 0, 10],
      [240, 0, 10],
      [240, -240, 10],
      [336, -240, 12],
    ],
  },
]
export const trackOf = (id: unknown) => TRACKS.find((t) => t.id === id)
