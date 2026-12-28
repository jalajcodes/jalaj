import * as THREE from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  float,
  floor,
  fract,
  hash,
  min,
  mix,
  mx_noise_float,
  normalWorld,
  normalize,
  positionView,
  positionWorld,
  round,
  select,
  smoothstep,
  step,
  texture,
  uv,
  vec2,
  vec3,
} from 'three/tsl'
import { uNight } from './environment'

/** 0 glass towers, 1 apartments, 2 offices over shops, 3 single house windows. */
export type Kind = 0 | 1 | 2 | 3
/** Width and height of one window bay, in metres. */
export const BAY: Record<Kind, [number, number]> = { 0: [1.9, 3.5], 1: [3.4, 3.1], 2: [2.7, 3.3], 3: [9, 9] }
/** Height of the shop floor. */
export const SHOP = 3.7

const NAMES = [
  ...['ラーメン', '居酒屋', 'カラオケ', '喫茶かもめ', '焼鳥', '薬局', '古本', '寿司'],
  ...['ゲーム', '酒場', '花屋', '時計店', 'パン工房', '八百屋', 'とんかつ', '文具'],
]

/** White shop names on black, two to a row. */
function names() {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 512
  const g = c.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, 1024, 512)
  g.fillStyle = '#fff'
  g.font = '800 52px "Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic",Meiryo,sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  NAMES.forEach((s, i) => g.fillText(s, (i % 2) * 512 + 256, 512 - Math.floor(i / 2) * 64 - 30, 480))
  const t = new THREE.CanvasTexture(c)
  t.anisotropy = 8
  return t
}

/** How many whole floors fit, and how tall that makes each. The shader and the ledges must agree on it. */
export function floors(kind: Kind, height: number) {
  const n = Math.max(1, Math.round(height / BAY[kind][1]))
  return { n, h: height / n }
}

/**
 * Walls with windows that fit the building and rooms behind the glass. Each instance needs two attributes:
 * `size` (width, height, depth) and `style` (1 with shops, look from 0 to 1, whole-number seed, 1 when round).
 */
export function facade(kind: Kind) {
  const m = new THREE.MeshStandardNodeMaterial()
  const p: any = positionWorld
  const n: any = normalWorld
  const size: any = attribute('size', 'vec3')
  const style: any = attribute('style', 'vec4')
  const at: any = uv()
  const look = style.y
  const width: any = select(n.x.abs().greaterThan(0.5), size.z, size.x)
  const wall: any = step(n.y.abs(), 0.5)
  const v: any = at.y.mul(size.y)
  const depth: any = positionView.z.negate()
  const far: any = smoothstep(170, 420, depth)
  const flat: any = smoothstep(70, 150, depth)

  const view: any = normalize(p.sub(cameraPosition))
  const along: any = view.x.mul(n.z).sub(view.z.mul(n.x))
  const into: any = view.dot(n).negate().max(0.05)
  /** Follows the view into a box-shaped room behind the wall, from a point on the glass. */
  const room = (x: any, y: any, w: any, h: any, d: number) => {
    const tx: any = select(along.greaterThan(0), w.sub(x), x).div(along.abs().max(0.001))
    const ty: any = select(view.y.greaterThan(0), h.sub(y), y).div(view.y.abs().max(0.001))
    const tz: any = float(d).div(into)
    const t: any = min(tx, min(ty, tz))
    const back: any = step(tz, min(tx, ty))
    const lid: any = step(ty, min(tx, tz))
    const hit: any = vec3(x.add(along.mul(t)), y.add(view.y.mul(t)), into.mul(t))
    const shade: any = mix(
      mix(float(0.62), select(view.y.greaterThan(0), float(1.15), float(0.38)), lid),
      float(0.85),
      back,
    ).mul(mix(float(1.1), float(0.6), hit.z.div(d)))
    return { hit, back, lid, shade }
  }

  const shops: any = style.x
  const base: any = shops.mul(SHOP)
  const tall: any = size.y.sub(base).max(0.01)
  const [bw, bh] = BAY[kind]
  const cols: any = round(width.div(mix(float(bw * 0.88), float(bw * 1.25), look))).max(1)
  const rows: any = round(tall.div(bh)).max(1)
  const cell: any = vec2(at.x.mul(cols), v.sub(base).div(tall).mul(rows))
  const id: any = floor(cell)
  const f: any = fract(cell)
  const W: any = width.div(cols)
  const H: any = tall.div(rows)

  const face: any = mix(round(n.x.mul(2).add(n.z)).add(3), float(0), style.w)
  const seed: any = round(id.x.add(id.y.mul(131)).add(face.mul(41)).add(round(style.z).mul(7919)))
  const rnd = (k: number): any => hash(seed.add(k * 100003))

  // The look of a building sets how much of each bay is glass.
  const [x0, y0, y1]: any[] = (
    [
      [mix(float(0.03), float(0.13), look), mix(float(0.1), float(0.3), fract(look.mul(7))), float(0.97)],
      [float(0.12), float(0.06), float(0.76)],
      [
        select(look.greaterThan(0.72), float(0), mix(float(0.09), float(0.2), fract(look.mul(5)))),
        float(0.27),
        float(0.84),
      ],
      [float(0.05), float(0.07), float(0.93)],
    ] as any[]
  )[kind]
  const x1: any = float(1).sub(x0)
  const pane: any = step(x0, f.x).mul(step(f.x, x1)).mul(step(y0, f.y)).mul(step(f.y, y1))
  const covers: any = x1.sub(x0).mul(y1.sub(y0))
  const upper: any = step(base, v).mul(step(2.2, tall)).mul(wall)
  const upperAll: any = kind === 3 ? wall : upper
  const win: any = mix(pane, covers, far).mul(upperAll)

  // Frames, a mullion down the middle and the shadow the wall throws on the recessed glass.
  const fx: any = min(f.x.sub(x0), x1.sub(f.x)).mul(W)
  const fy: any = min(f.y.sub(y0), y1.sub(f.y)).mul(H)
  const middle: any = kind === 0 ? float(1) : f.x.sub(0.5).abs().mul(W)
  const frame: any = float(1)
    .sub(step(0.07, min(fx, min(fy, middle.add(0.03)))))
    .mul(pane)
    .mul(upperAll)
    .mul(float(1).sub(flat))
  const lintel: any = float(1).sub(smoothstep(0.05, 0.4, y1.sub(f.y).mul(H)))

  const lit: any = step(rnd(1), [0.34, 0.46, 0.5, 0.62][kind])
  const lamp: any = mix(vec3(1, 0.66, 0.32), vec3(0.74, 0.9, 1), step(kind === 1 || kind === 3 ? 0.86 : 0.6, rnd(2)))
  const inside = room(f.x.mul(W), f.y.mul(H), W, H, kind === 0 ? 6 : 4)
  const things: any = inside.back.mul(
    step(
      inside.hit.y.div(H),
      hash(floor(inside.hit.x.mul(1.3)).add(seed.mul(7)).add(500))
        .mul(0.5)
        .add(0.08),
    ),
  )
  const deep: any = mix(inside.shade.mul(mix(float(1), float(0.45), things)), float(0.62), flat)
  const drop: any = f.y.sub(y0).div(y1.sub(y0))
  const blind: any = step(kind === 0 ? 0.7 : 0.5, rnd(3)).mul(step(float(1).sub(rnd(4).mul(0.9)), drop))
  const slats: any = mix(
    step(0.3, fract(v.mul(7)))
      .mul(0.25)
      .add(0.75),
    float(0.9),
    flat,
  )

  // Shops: one unit every few metres, open or behind a shutter, with a sign board above.
  const units: any = round(width.div(4.6)).max(1)
  const unit: any = floor(at.x.mul(units))
  const uf: any = fract(at.x.mul(units))
  const uw: any = width.div(units)
  const shopSeed: any = round(unit.add(face.mul(17)).add(round(style.z).mul(977)).add(50000))
  const shut: any = step(hash(shopSeed), 0.2)
  const front: any = step(0.04, uf).mul(step(uf, 0.96)).mul(step(v, 2.95)).mul(shops).mul(wall)
  const glazed: any = front.mul(step(0.42, v))
  const store = room(uf.mul(uw), v, uw, float(3.05), 5)
  const run: any = store.hit.x.add(store.hit.z)
  // Shelves of goods in most shops; the rest have panelled walls and a dark counter.
  const row: any = store.hit.y.mul(2.1)
  const slot: any = run.mul(5.5)
  const goods: any = hash(round(floor(slot).add(400).add(floor(row).mul(1031)).add(shopSeed.mul(3))))
  const sells: any = step(0.35, hash(shopSeed.add(11)))
  const low: any = step(store.hit.y, 2.3).mul(float(1).sub(store.lid)).mul(float(1).sub(flat))
  const item: any = step(fract(row), goods.mul(0.45).add(0.35)).mul(step(0.12, fract(slot)))
  const ware: any = mix(
    vec3(0.55, 0.12, 0.07),
    mix(vec3(0.08, 0.26, 0.28), vec3(0.62, 0.46, 0.2), step(0.62, goods)),
    step(0.3, goods),
  )
  const stock: any = mix(vec3(0.2, 0.15, 0.1), ware, item)
  const panels: any = vec3(0.42, 0.25, 0.13).mul(
    step(0.06, fract(run.mul(1.2)))
      .mul(0.4)
      .add(0.6),
  )
  const shopLamp: any = mix(vec3(1, 0.8, 0.52), vec3(0.86, 0.95, 1), step(0.6, hash(shopSeed.add(7))))
  const store3: any = mix(shopLamp.mul(0.72), mix(panels, stock, sells), low.mul(0.92)).mul(store.shade)

  const boardOn: any = step(0.02, uf).mul(step(uf, 0.98)).mul(step(3.02, v)).mul(step(v, 3.62)).mul(shops).mul(wall)
  const hue: any = hash(shopSeed.add(21))
  const paint: any = mix(
    mix(vec3(0.62, 0.09, 0.06), vec3(0.04, 0.25, 0.28), step(0.25, hue)),
    mix(vec3(0.8, 0.5, 0.08), vec3(0.86, 0.83, 0.74), step(0.75, hue)),
    step(0.5, hue),
  )
  const pick: any = floor(hash(shopSeed.add(33)).mul(NAMES.length))
  const word: any = vec2(uf.sub(0.5).mul(uw).div(3.6).add(0.5), v.sub(3.05).div(0.54))
  const spot: any = vec2(
    word.x.clamp(0.01, 0.99).add(pick.mod(2)).div(2),
    word.y
      .clamp(0.02, 0.98)
      .add(floor(pick.div(2)))
      .div(NAMES.length / 2),
  )
  const text: any = kind === 2 ? (texture(names(), spot) as any).r : float(0)
  const board: any = mix(paint, mix(vec3(0.95, 0.92, 0.84), vec3(0.12, 0.08, 0.06), step(0.5, hue)), text)

  // Weather stains run down the walls; joints mark each floor.
  const stain: any = mx_noise_float(vec3(p.x.add(p.z).mul(0.7), p.y.mul(0.09), style.z)).mul(0.1)
  const joint: any = step(f.y, float(0.05).div(H)).mul(upper).mul(float(1).sub(flat))
  const roof: any = vec3(0.5).add(mx_noise_float(p.mul(0.35)).mul(0.08))
  const brick: any = vec3(
    float(0.94)
      .add(stain)
      .sub(joint.mul(kind === 0 ? 0 : 0.3)),
  )
  const glass: any = vec3(0.09, 0.14, 0.18)
    .add(rnd(5).mul(0.06))
    .mul(mix(float(0.7), float(1.3), deep))
  const behind: any = mix(glass, vec3(0.62, 0.6, 0.54).mul(slats), blind.mul(mix(float(0.85), float(0.4), far)))
  let color: any = mix(roof, brick, wall)
  color = mix(color, behind.mul(mix(float(1), float(0.45), lintel.mul(float(1).sub(flat)))), win)
  color = mix(color, vec3(kind === 0 ? 0.55 : 0.32), frame)
  color = mix(color, vec3(0.2), front)
  color = mix(color, store3.mul(0.6), glazed)
  color = mix(
    color,
    vec3(0.5).mul(
      step(0.25, fract(v.mul(5)))
        .mul(0.3)
        .add(0.7),
    ),
    front.mul(shut),
  )
  color = mix(color, board, boardOn)
  m.colorNode = color

  const shine: any = win
    .mul(float(1).sub(blind.mul(0.8)))
    .mul(float(1).sub(frame))
    .add(glazed.mul(float(1).sub(shut)))
  m.roughnessNode = mix(float(0.88), float(0.14), shine) as any
  m.metalnessNode = shine.mul(0.5)

  const bright: any = mix(float(0.4), float(1), rnd(6))
  const home: any = lamp
    .mul(lit)
    .mul(bright)
    .mul(mix(deep, slats.mul(0.5), blind))
    .mul(float(1).sub(frame.mul(0.85)))
  const trade: any = store3
    .mul(glazed)
    .mul(float(1).sub(shut))
    .mul(mix(float(0.7), float(1.1), hash(shopSeed.add(5))))
    .mul(0.85)
  m.emissiveNode = home
    .mul(win)
    .add(board.mul(boardOn).mul(0.6))
    .mul(uNight)
    .add(trade.mul(uNight.max(0.22)))
    .mul(mix(float(1), float(0.6), far)) as any
  return m
}
