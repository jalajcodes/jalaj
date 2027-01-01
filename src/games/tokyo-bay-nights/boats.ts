import * as THREE from 'three/webgpu'
import { JETTIES, STEP, WATER_Y, dist2, type Physics } from './core'
import type { Game } from './game'
import { Batch } from './geo'
import { SPECS, type Vehicle } from './vehicle'

interface Berth {
  spec: string
  x: number
  z: number
  yaw: number
  v?: Vehicle
}

const BERTHS: Berth[] = [
  { spec: 'runabout', x: -470, z: 7.4, yaw: -Math.PI / 2 },
  { spec: 'jetski', x: -458, z: -7, yaw: -Math.PI / 2 },
  { spec: 'trawler', x: -44.4, z: 394, yaw: 0 },
  { spec: 'runabout', x: -35.9, z: 393, yaw: 0 },
  { spec: 'jetski', x: 393, z: 3.6, yaw: Math.PI / 2 },
  { spec: 'runabout', x: 394, z: -4.1, yaw: Math.PI / 2 },
]

/** Gates of the run round the island, in order. */
export const GATES: [number, number][] = [
  // Clear of the expressway's pillars, which stand in rows on either side of this line.
  [0, 441],
  [-250, 441],
  [-470, 380],
  [-530, 150],
  [-530, -150],
  [-470, -380],
  [-250, -450],
  [0, -455],
  [250, -450],
  [450, -380],
  [520, -150],
  [520, 150],
  [450, 380],
  [250, 441],
]

/** Boats moored at the pier and the jetties. One that is lost or left far away turns up at its berth again. */
export class Boats {
  private timer = 0

  constructor(
    private game: Game,
    scene: THREE.Scene,
    phys: Physics,
  ) {
    const b = new Batch()
    for (const { x0, x1, z0, z1 } of JETTIES) {
      const [x, z, w, d] = [(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0]
      phys.box(x, -0.25, z, w / 2, 0.25, d / 2)
      b.box('#8a6f52', x, -0.23, z, w, 0.5, d)
      const long = Math.max(w, d)
      for (let o = -long / 2 + 1; o < long / 2; o += 6)
        for (const s of [-1, 1])
          b.cyl('#5f4c39', w > d ? x + o : x + (s * w) / 2, -3.2, w > d ? z + (s * d) / 2 : z + o, 0.22, 0.22, 8, 6)
    }
    GATES.forEach(([x, z], i) => {
      const [ax, az] = GATES[(i + 1) % GATES.length]
      const a = Math.atan2(ax - x, az - z)
      for (const s of [-1, 1]) {
        const [bx, bz] = [x + Math.cos(a) * s * 11, z - Math.sin(a) * s * 11]
        b.cyl(s > 0 ? '#2f8f5b' : '#c8392b', bx, WATER_Y + 0.3, bz, 0.7, 0.9, 1.2, 12)
        b.cyl(s > 0 ? '#2f8f5b' : '#c8392b', bx, WATER_Y + 1.7, bz, 0.12, 0.4, 1.8, 8)
        b.cyl('#fff6dc', bx, WATER_Y + 2.7, bz, 0.2, 0.2, 0.3, 8)
      }
    })
    const m = new THREE.Mesh(b.geometry(), new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8 }))
    m.receiveShadow = true
    scene.add(m)
  }

  moor() {
    for (const b of BERTHS) this.place(b)
  }

  private place(b: Berth) {
    const g = this.game
    if (b.v) g.removeVehicle(b.v)
    b.v = g.launch(SPECS[b.spec], b.x, b.z, b.yaw)
    b.v.pinned = true
  }

  step() {
    if ((this.timer += STEP) < 2) return
    this.timer = 0
    const p = this.game.player
    for (const b of BERTHS) {
      const v = b.v
      const gone = !v || v.wrecked || !this.game.vehicles.includes(v) || dist2(v.pos.x, v.pos.z, b.x, b.z) > 12
      if (!gone || (v && v === p.car)) continue
      if (v && dist2(v.pos.x, v.pos.z, p.pos.x, p.pos.z) < 120) continue
      if (dist2(b.x, b.z, p.pos.x, p.pos.z) < 60) continue
      this.place(b)
    }
  }

  /** Dry, level ground within reach of a boat, for stepping off it. */
  static ashore(phys: Physics, v: Vehicle) {
    for (let r = v.spec.W / 2 + 0.7; r < v.spec.W / 2 + 4.5; r += 0.6)
      for (let k = 0; k < 12; k++) {
        const a = v.yaw + Math.PI / 2 + (k * Math.PI) / 6
        const [x, z] = [v.pos.x + Math.sin(a) * r, v.pos.z + Math.cos(a) * r]
        const hit = phys.cast(x, 3, z, 0, -1, 0, 3.6, 1)
        if (hit && hit.timeOfImpact > 1.5) return { x, y: 3 - hit.timeOfImpact, z }
      }
    return null
  }
}
