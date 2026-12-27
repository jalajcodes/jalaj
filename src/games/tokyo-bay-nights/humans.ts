import * as THREE from 'three/webgpu'
import { pick } from './core'

export type Pose = 'move' | 'aim' | 'down' | 'swim' | 'punch' | 'hands'
export interface Look {
  skin: string
  hair: string
  top: string
  legs: string
  shoe: string
  cap?: boolean
}
const SKIN = ['#f0cba8', '#e2b48c', '#d9a57c', '#c68e63', '#8d5a3b']
const HAIR = ['#1d1a19', '#2b2220', '#171718', '#4b3427', '#8a8682', '#7a3b28']
const TOP = ['#e9e4d6', '#27405a', '#a63a2c', '#59704f', '#c99a3a', '#3a3f43', '#7f97a1', '#d5a295', '#1f6b73']
const LEGS = ['#2a3038', '#4b4a45', '#8b8068', '#1e2226', '#5a6a78']
export const randomLook = (): Look => ({
  skin: pick(SKIN),
  hair: pick(HAIR),
  top: pick(TOP),
  legs: pick(LEGS),
  shoe: pick(['#e8e5dc', '#1d1f21', '#6a4731']),
})
export const COP_LOOK: Look = {
  skin: SKIN[1],
  hair: '#1c2a42',
  top: '#8fb0cf',
  legs: '#1c2a42',
  shoe: '#15171a',
  cap: true,
}
export const CREW_LOOK: Look = { skin: SKIN[1], hair: '#171718', top: '#d8d2c4', legs: '#2a2c30', shoe: '#1d1f21' }
export const MIKA: Look = { skin: SKIN[0], hair: '#1d1a19', top: '#e0892b', legs: '#26364a', shoe: '#e8e5dc' }

let nextId = 1
export class Human {
  id = nextId++
  pos = new THREE.Vector3()
  vel = new THREE.Vector3()
  yaw = 0
  phase = Math.random() * 6
  gait = 0
  pose: Pose = 'move'
  tilt = 0
  health = 100
  dead = false
  downFor = 0
  aimPitch = 0
  punch = 0
  armed = false
  hidden = false
  constructor(public look: Look = randomLook()) {}
}

const MAX = 90
const base = new THREE.Matrix4()
const m = new THREE.Matrix4()
const a = new THREE.Matrix4()
const e = new THREE.Euler()
const q = new THREE.Quaternion()
const v = new THREE.Vector3()
const one = new THREE.Vector3(1, 1, 1)
const c = new THREE.Color()

const hang = (g: THREE.BufferGeometry, len: number) => g.translate(0, -len / 2, 0)

export class HumanRenderer {
  private part: Record<string, THREE.InstancedMesh> = {}
  private count: Record<string, number> = {}

  constructor(scene: THREE.Scene) {
    const torso = new THREE.CapsuleGeometry(0.17, 0.3, 4, 10).scale(1.22, 1, 0.78)
    const defs: Record<string, [THREE.BufferGeometry, number]> = {
      torso: [torso, 1],
      hips: [new THREE.CapsuleGeometry(0.15, 0.1, 3, 8).scale(1.12, 1, 0.82), 1],
      head: [new THREE.SphereGeometry(0.135, 12, 10).scale(0.92, 1.12, 1), 1],
      hair: [new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, 1.75).scale(0.96, 1.08, 1.04).rotateX(-0.42), 1],
      cap: [new THREE.CylinderGeometry(0.17, 0.15, 0.1, 12).translate(0, 0.12, 0), 1],
      thigh: [hang(new THREE.CapsuleGeometry(0.085, 0.3, 3, 8), 0.42), 2],
      shin: [hang(new THREE.CapsuleGeometry(0.066, 0.3, 3, 8), 0.4), 2],
      shoe: [new THREE.BoxGeometry(0.1, 0.075, 0.24).translate(0, -0.415, 0.05), 2],
      upper: [hang(new THREE.CapsuleGeometry(0.06, 0.2, 3, 8), 0.28), 2],
      fore: [hang(new THREE.CapsuleGeometry(0.048, 0.24, 3, 8), 0.3), 2],
      gun: [new THREE.BoxGeometry(0.05, 0.22, 0.1).translate(0, -0.4, 0.06), 1],
    }
    for (const [k, [g, n]] of Object.entries(defs)) {
      const im = new THREE.InstancedMesh(g, new THREE.MeshStandardNodeMaterial({ roughness: 0.8 }), MAX * n)
      im.setColorAt(0, c.set('#fff'))
      im.frustumCulled = false
      im.castShadow = true
      im.receiveShadow = true
      im.count = 0
      scene.add(im)
      this.part[k] = im
    }
  }

  private put(k: string, mat: THREE.Matrix4, color: string) {
    const i = this.count[k]++
    this.part[k].setMatrixAt(i, mat)
    this.part[k].setColorAt(i, c.set(color))
  }
  private at(parent: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry = 0, rz = 0) {
    return a.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one).premultiply(parent)
  }

  draw(list: Human[], eye: THREE.Vector3) {
    for (const k in this.part) this.count[k] = 0
    let n = 0
    for (const h of list) {
      if (h.hidden || n >= MAX || (h.pos.x - eye.x) ** 2 + (h.pos.z - eye.z) ** 2 > 150 ** 2) continue
      n++
      this.one(h)
    }
    for (const k in this.part) {
      const im = this.part[k]
      im.count = this.count[k]
      im.instanceMatrix.needsUpdate = true
      im.instanceColor!.needsUpdate = true
    }
  }

  private one(h: Human) {
    const L = h.look
    const run = Math.min(1, h.gait / 7)
    const amp = h.gait < 0.2 ? 0 : 0.42 + run * 0.6
    const s = Math.sin(h.phase) * amp
    const bob = Math.abs(Math.cos(h.phase)) * 0.045 * (amp ? 1 : 0)
    const swim = h.pose === 'swim'
    const lean = swim ? 1.25 : run * 0.17
    e.set(h.tilt * -1.5 + lean, h.yaw, 0, 'YXZ')
    base.compose(v.set(h.pos.x, h.pos.y + bob + h.tilt * 0.16 + (swim ? 0.25 : 0), h.pos.z), q.setFromEuler(e), one)
    e.order = 'XYZ'

    this.put('hips', m.copy(this.at(base, 0, 0.94, 0, 0)), L.legs)
    const chest = m.copy(this.at(base, 0, 1.22, 0, 0, s * 0.16)).clone()
    this.put('torso', chest, L.top)
    this.put('head', m.copy(this.at(chest, 0, 0.44, 0.01, h.pose === 'aim' ? -h.aimPitch * 0.5 : 0)), L.skin)
    this.put('hair', m, L.hair)
    if (L.cap) this.put('cap', m, L.hair)

    for (const side of [-1, 1]) {
      const sw = side * s
      const thigh = this.at(base, side * 0.1, 0.9, 0, swim ? Math.sin(h.phase * 2) * side * 0.4 : -sw).clone()
      this.put('thigh', thigh, L.legs)
      const knee = Math.max(0, Math.sin(h.phase + (side > 0 ? 0 : Math.PI) + 1.9)) * amp * 1.25
      this.put('shin', this.at(thigh, 0, -0.42, 0, knee), L.legs)
      this.put('shoe', a, L.shoe)

      let up = sw * 0.85
      let el = -0.25 - run * 1.1
      let out = side * 0.09
      if (h.pose === 'aim') {
        up = -Math.PI / 2 - h.aimPitch
        el = side < 0 ? 0 : -0.25
        out = side < 0 ? -0.05 : -0.5
      } else if (h.pose === 'hands') {
        up = -2.9
        el = -0.3
      } else if (swim) {
        up = -Math.PI + Math.sin(h.phase + side) * 1.1
        el = -0.2
      } else if (h.punch > 0 && side < 0) {
        up = -1.5 * Math.sin(h.punch * Math.PI)
        el = -1.6 * (1 - Math.sin(h.punch * Math.PI))
      } else if (h.tilt > 0.5) {
        up = -0.5 * side
        out = side * 0.9
      }
      const arm = this.at(chest, side * 0.245, 0.17, 0, up, 0, out).clone()
      this.put('upper', arm, L.top)
      this.put('fore', this.at(arm, 0, -0.28, 0, el), L.skin)
      if (h.armed && side < 0 && h.tilt < 0.5) this.put('gun', a, '#1c2022')
    }
  }
}
