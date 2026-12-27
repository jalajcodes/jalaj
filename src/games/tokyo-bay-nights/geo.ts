import * as THREE from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const col = new THREE.Color()

export function tint(g: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
  const out = g.index ? g.toNonIndexed() : g
  col.set(color)
  const n = out.attributes.position.count
  const c = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3)
  out.setAttribute('color', new THREE.BufferAttribute(c, 3))
  out.deleteAttribute('uv')
  return out
}

export class Batch {
  parts: THREE.BufferGeometry[] = []

  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, yaw = 0) {
    const t = tint(g, color)
    if (yaw) t.rotateY(yaw)
    t.translate(x, y, z)
    this.parts.push(t)
    return this
  }
  box(color: THREE.ColorRepresentation, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, yaw)
  }
  cyl(color: THREE.ColorRepresentation, x: number, y: number, z: number, r0: number, r1: number, h: number, seg = 8) {
    return this.add(new THREE.CylinderGeometry(r0, r1, h, seg), color, x, y, z)
  }
  gable(color: THREE.ColorRepresentation, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0) {
    const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)])
    const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false })
    g.translate(0, 0, -w / 2).rotateY(Math.PI / 2)
    return this.add(g, color, x, y, z, yaw)
  }
  geometry() {
    const g = mergeGeometries(this.parts, false)!
    this.parts = []
    return g
  }
}

/** A lit sign with text, readable from its +z side and dark behind. */
export function board(text: string, w: number, h: number, bg: string, fg = '#fdf8ea') {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = Math.round((1024 * h) / w)
  const g = c.getContext('2d')!
  g.fillStyle = bg
  g.fillRect(0, 0, c.width, c.height)
  g.strokeStyle = g.fillStyle = fg
  g.lineWidth = 6
  g.strokeRect(9, 9, c.width - 18, c.height - 18)
  g.font = `800 ${c.height * 0.56}px "Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic",Meiryo,sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, c.width / 2, c.height * 0.53, c.width - 60)
  const map = new THREE.CanvasTexture(c)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicNodeMaterial({ map }))
  front.position.z = 0.08
  const back = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.2, h + 0.2, 0.12),
    new THREE.MeshStandardNodeMaterial({ color: '#2a3235' }),
  )
  const out = new THREE.Group()
  out.add(front, back)
  return out
}
