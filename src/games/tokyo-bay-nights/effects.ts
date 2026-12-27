import * as THREE from 'three/webgpu'
import { rand } from './core'

const N = 420
const m = new THREE.Matrix4()
const q = new THREE.Quaternion()
const p = new THREE.Vector3()
const s = new THREE.Vector3()
const c = new THREE.Color()
const up = new THREE.Vector3(0, 1, 0)

class Pool {
  im: THREE.InstancedMesh
  data = new Float32Array(N * 10)
  next = 0
  constructor(scene: THREE.Scene, mat: THREE.Material) {
    this.im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat, N)
    this.im.frustumCulled = false
    this.im.setColorAt(0, c)
    for (let i = 0; i < N; i++) this.im.setMatrixAt(i, m.makeScale(0, 0, 0))
    scene.add(this.im)
  }
  emit(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    grow: number,
    grav: number,
    color: THREE.ColorRepresentation,
    boost = 1,
  ) {
    const i = this.next
    this.next = (i + 1) % N
    this.data.set([x, y, z, vx, vy, vz, life, size, grow, grav], i * 10)
    this.im.setColorAt(i, c.set(color).multiplyScalar(boost))
    this.im.instanceColor!.needsUpdate = true
  }
  update(dt: number) {
    const d = this.data
    for (let i = 0; i < N; i++) {
      const o = i * 10
      if (d[o + 6] <= 0) continue
      d[o + 6] -= dt
      d[o + 4] -= d[o + 9] * dt
      for (let k = 0; k < 3; k++) d[o + k] += d[o + 3 + k] * dt
      d[o + 7] += d[o + 8] * dt
      const r = Math.max(0, d[o + 7] * Math.min(1, d[o + 6] * 3))
      this.im.setMatrixAt(i, m.compose(p.set(d[o], d[o + 1], d[o + 2]), q.setFromAxisAngle(up, i), s.setScalar(r)))
    }
    this.im.instanceMatrix.needsUpdate = true
  }
}

const SKIDS = 700
const STAINS = 90
export class Effects {
  private puff: Pool
  private spark: Pool
  private skid: THREE.InstancedMesh
  private skidAt = 0
  private stain: THREE.InstancedMesh
  private stainAt = 0
  private tracers: { m: THREE.Mesh; t: number }[] = []
  private flash = new THREE.PointLight('#ffb866', 0, 26, 1.6)

  constructor(scene: THREE.Scene) {
    this.puff = new Pool(
      scene,
      new THREE.MeshStandardNodeMaterial({ roughness: 1, transparent: true, opacity: 0.5, depthWrite: false }),
    )
    this.spark = new Pool(scene, new THREE.MeshBasicNodeMaterial())
    this.skid = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.2, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicNodeMaterial({ color: '#0a0b0c', transparent: true, opacity: 0.5, depthWrite: false }),
      SKIDS,
    )
    this.skid.frustumCulled = false
    for (let i = 0; i < SKIDS; i++) this.skid.setMatrixAt(i, m.makeScale(0, 0, 0))
    this.stain = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 9).rotateX(-Math.PI / 2),
      new THREE.MeshStandardNodeMaterial({
        color: '#5e0b0a',
        roughness: 0.35,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
      STAINS,
    )
    this.stain.frustumCulled = false
    for (let i = 0; i < STAINS; i++) this.stain.setMatrixAt(i, m.makeScale(0, 0, 0))
    scene.add(this.skid, this.stain, this.flash)
    const g = new THREE.BoxGeometry(0.03, 0.03, 1)
    for (let i = 0; i < 16; i++) {
      const t = new THREE.Mesh(g, new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(4, 2.8, 1.2) }))
      t.visible = false
      scene.add(t)
      this.tracers.push({ m: t, t: 0 })
    }
  }
  smoke(x: number, y: number, z: number, color = '#b9b7b0', size = 0.22, rise = 1.2) {
    this.puff.emit(x, y, z, rand(-0.5, 0.5), rise + rand(0, 0.7), rand(-0.5, 0.5), rand(0.6, 1.4), size, 0.7, 0, color)
  }
  sparks(x: number, y: number, z: number, n: number, color = '#ffb04a') {
    for (let i = 0; i < n; i++)
      this.spark.emit(
        x,
        y,
        z,
        rand(-5, 5),
        rand(1, 6),
        rand(-5, 5),
        rand(0.2, 0.6),
        rand(0.02, 0.05),
        0,
        14,
        color,
        2.6,
      )
  }
  confetti(x: number, y: number, z: number, color: string) {
    for (let i = 0; i < 26; i++)
      this.spark.emit(x, y, z, rand(-3, 3), rand(3, 7), rand(-3, 3), rand(0.7, 1.3), 0.07, 0, 9, color, 1.3)
  }
  fire(x: number, y: number, z: number) {
    this.spark.emit(
      x + rand(-0.4, 0.4),
      y,
      z + rand(-0.4, 0.4),
      0,
      rand(1.5, 3.5),
      0,
      rand(0.25, 0.5),
      rand(0.12, 0.26),
      -0.2,
      0,
      Math.random() < 0.5 ? '#ff7a1e' : '#ffc04a',
      2.2,
    )
    if (Math.random() < 0.4) this.smoke(x, y + 1, z, '#2b2927', 0.35, 3)
  }
  explosion(x: number, y: number, z: number) {
    for (let i = 0; i < 46; i++)
      this.spark.emit(
        x,
        y + 0.6,
        z,
        rand(-9, 9),
        rand(1, 10),
        rand(-9, 9),
        rand(0.3, 0.9),
        rand(0.15, 0.6),
        -0.2,
        8,
        i % 2 ? '#ff6a1a' : '#ffd060',
        2.6,
      )
    for (let i = 0; i < 22; i++)
      this.puff.emit(
        x,
        y + 1,
        z,
        rand(-4, 4),
        rand(2, 7),
        rand(-4, 4),
        rand(1.2, 2.6),
        rand(0.5, 1.1),
        0.9,
        0,
        '#322f2c',
      )
    this.light(x, y + 2, z, 900)
  }
  light(x: number, y: number, z: number, power: number) {
    this.flash.position.set(x, y, z)
    this.flash.intensity = power
  }
  skidMark(x: number, y: number, z: number, yaw: number, len: number) {
    this.skid.setMatrixAt(this.skidAt, m.compose(p.set(x, y, z), q.setFromAxisAngle(up, yaw), s.set(1, 1, len)))
    this.skidAt = (this.skidAt + 1) % SKIDS
    this.skid.instanceMatrix.needsUpdate = true
  }
  /** A spray from a bullet wound, thrown mostly the way the bullet was going, with a few drops on the ground. */
  blood(at: THREE.Vector3, dir: THREE.Vector3, ground: number) {
    for (let i = 0; i < 16; i++) {
      const k = rand(0.5, 3.4)
      const back = i % 4 === 0 ? -0.6 : 1
      this.spark.emit(
        at.x,
        at.y,
        at.z,
        dir.x * k * back + rand(-1, 1),
        rand(-0.2, 2.2),
        dir.z * k * back + rand(-1, 1),
        rand(0.3, 0.65),
        rand(0.014, 0.042),
        0,
        11,
        i % 3 ? '#8f1410' : '#b3231b',
      )
    }
    for (let i = 0; i < 3; i++) {
      const r = rand(0.05, 0.17)
      const far = rand(0.1, 1.1)
      p.set(at.x + dir.x * far + rand(-0.25, 0.25), ground + 0.035 + i * 0.002, at.z + dir.z * far + rand(-0.25, 0.25))
      this.stain.setMatrixAt(
        this.stainAt,
        m.compose(p, q.setFromAxisAngle(up, rand(0, 6)), s.set(r, 1, r * rand(0.6, 1.5))),
      )
      this.stainAt = (this.stainAt + 1) % STAINS
    }
    this.stain.instanceMatrix.needsUpdate = true
  }
  tracer(a: THREE.Vector3, b: THREE.Vector3, soft = false) {
    const t = this.tracers.find((k) => k.t <= 0) ?? this.tracers[0]
    t.t = 0.06
    t.m.visible = true
    t.m.position.lerpVectors(a, b, 0.5)
    t.m.lookAt(b)
    t.m.scale.z = a.distanceTo(b)
    this.light(a.x, a.y, a.z, 40)
    if (!soft) this.sparks(b.x, b.y, b.z, 4)
  }
  update(dt: number) {
    this.puff.update(dt)
    this.spark.update(dt)
    this.flash.intensity *= Math.exp(-dt * 14)
    for (const t of this.tracers) if (t.t > 0 && (t.t -= dt) <= 0) t.m.visible = false
  }
}
