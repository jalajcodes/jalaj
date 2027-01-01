import * as THREE from 'three/webgpu'
import { LAYER, RAPIER, groups, type Physics } from './core'
import { Batch, board } from './geo'
import { Path } from './highway'
import { TRACKS, type Track } from './tracks'

/** A track laid out in the city. */
export interface Course extends Track {
  path: Path
  start: number
  /** Runs on ordinary streets, which are closed to traffic for the race. */
  street: boolean
}

const TITLES: Record<string, string> = { neon: 'ネオン環状線 NEON CIRCUIT', docks: '北埠頭 KITA DOCKS' }

/** The street tracks: a gantry over each start line, and barriers that stand across the side streets during a race. */
export class Courses {
  list: Course[]
  private barriers: { id: string; group: THREE.Group; solid: RAPIER.Collider[] }[] = []

  constructor(
    private scene: THREE.Scene,
    private phys: Physics,
    loop: Path,
    start: number,
  ) {
    this.list = TRACKS.map((t) => {
      if (!t.corners.length) return { ...t, path: loop, start, street: false }
      const path = new Path(t.corners, true, 8, () => 0)
      return { ...t, path, start: path.locate(t.line.x, t.line.z).s, street: true }
    })
    const posts = new Batch()
    const arrows = [this.chevrons(false), this.chevrons(true)]
    for (const c of this.list) {
      if (!c.street) continue
      this.gantry(c, posts)
      this.fence(c, arrows)
    }
    const m = new THREE.Mesh(
      posts.geometry(),
      new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6 }),
    )
    m.castShadow = true
    scene.add(m)
  }

  private gantry(c: Course, posts: Batch) {
    for (const o of [-9, 9]) {
      const p = c.path.at(c.start, o)
      posts.cyl('#d8d5ca', p.x, 3.4, p.z, 0.13, 0.17, 6.8, 8)
      this.phys.pole(p.x, 3.4, p.z, 0.16, 3.4, 0.16)
    }
    const p = c.path.at(c.start)
    posts.box('#d8d5ca', p.x, 5.5, p.z, 18, 0.16, 0.16, p.yaw)
    posts.box('#d8d5ca', p.x, 6.7, p.z, 18, 0.16, 0.16, p.yaw)
    for (const turn of [0, Math.PI]) {
      const b = board(TITLES[c.id], 11, 1.3, '#16343c', '#ffc65a')
      b.position.set(p.x + Math.sin(p.yaw + turn) * 0.12, 6.1, p.z + Math.cos(p.yaw + turn) * 0.12)
      b.rotation.y = p.yaw + turn
      this.scene.add(b)
    }
    const line = new THREE.Group()
    const white = new THREE.MeshStandardNodeMaterial({ color: '#e9ebe4', roughness: 0.9 })
    for (let i = 0; i < 20; i++) {
      const sq = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7).rotateX(-Math.PI / 2), white)
      sq.position.set(-6.65 + i * 0.7, 0.05, i % 2 ? 0.35 : -0.35)
      line.add(sq)
    }
    line.position.set(p.x, 0, p.z)
    line.rotation.y = p.yaw
    this.scene.add(line)
  }

  private chevrons(left: boolean) {
    const c = document.createElement('canvas')
    c.width = 1024
    c.height = 96
    const g = c.getContext('2d')!
    g.fillStyle = '#f3efe2'
    g.fillRect(0, 0, 1024, 96)
    g.fillStyle = '#c8392b'
    for (let x = 0; x < 1024; x += 128) {
      const at = (dx: number) => x + (left ? 104 - dx : dx)
      g.beginPath()
      g.moveTo(at(10), 0)
      g.lineTo(at(56), 0)
      g.lineTo(at(94), 48)
      g.lineTo(at(56), 96)
      g.lineTo(at(10), 96)
      g.lineTo(at(48), 48)
      g.fill()
    }
    const map = new THREE.CanvasTexture(c)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 8
    return new THREE.MeshBasicNodeMaterial({ map, side: THREE.DoubleSide })
  }

  /** At each bend, a striped barrier across the street that goes straight on. */
  private fence(c: Course, arrows: THREE.Material[]) {
    const group = new THREE.Group()
    const solid: RAPIER.Collider[] = []
    const n = c.corners.length
    c.corners.forEach(([x, z], i) => {
      const [ax, az] = c.corners[(i + n - 1) % n]
      const [bx, bz] = c.corners[(i + 1) % n]
      const [ix, iz] = [Math.sign(x - ax), Math.sign(z - az)]
      const left = (bx - x) * iz - (bz - z) * ix > 0
      const yaw = Math.atan2(-ix, -iz)
      const [px, pz] = [x + ix * 11, z + iz * 11]
      const m = new THREE.Mesh(new THREE.PlaneGeometry(15, 1.2), arrows[+left])
      m.position.set(px, 0.75, pz)
      m.rotation.y = yaw
      group.add(m)
      const body = this.phys.world.createCollider(
        RAPIER.ColliderDesc.cuboid(7.5, 0.7, 0.2)
          .setTranslation(px, 0.7, pz)
          .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
          .setCollisionGroups(groups(LAYER.PROP, 0xffff))
          .setFriction(0.2),
      )
      body.setEnabled(false)
      solid.push(body)
    })
    group.visible = false
    this.scene.add(group)
    this.barriers.push({ id: c.id, group, solid })
  }

  /** Puts up the barriers of one track and takes down the rest. */
  close(id: string | null) {
    for (const b of this.barriers) {
      b.group.visible = b.id === id
      for (const s of b.solid) s.setEnabled(b.id === id)
    }
  }

  get(id = 'loop') {
    return this.list.find((c) => c.id === id) ?? this.list[0]
  }
}
