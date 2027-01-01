import * as THREE from 'three/webgpu'
import { STATIONS } from './audio'
import { PLACES, type City } from './city'
import { HALF, ISLAND, PITCH, clamp, dist2, nodeAt } from './core'
import type { Game } from './game'
import type { Human } from './humans'
import { TRACK_Z } from './rail'
import { lapTime } from './laps'
import { WEAPONS } from './player'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const MAP = 1100
const SCALE = MAP / 1020
const mx = (x: number) => (x + 510) * SCALE

export class Hud {
  private game!: Game
  private base!: HTMLCanvasElement
  private mini = $<HTMLCanvasElement>('minimap')
  private big = $<HTMLCanvasElement>('bigmap')
  private toastT = 0
  private bannerT = 0
  private cashT = 0
  private last: Record<string, string> = {}

  bind(game: Game) {
    this.game = game
    this.base = this.paint(game.city)
  }

  private set(id: string, v: string, html = false) {
    if (this.last[id] === v) return
    this.last[id] = v
    if (html) $(id).innerHTML = v
    else $(id).textContent = v
  }
  private show(id: string, on: boolean) {
    const k = `${id}:on`
    if (this.last[k] === String(on)) return
    this.last[k] = String(on)
    $(id).classList.toggle('on', on)
  }

  private paint(city: City) {
    const c = document.createElement('canvas')
    c.width = c.height = MAP
    const g = c.getContext('2d')!
    g.fillStyle = '#1b5a63'
    g.fillRect(0, 0, MAP, MAP)
    g.fillStyle = '#cdbb90'
    g.fillRect(mx(ISLAND.x0), mx(ISLAND.z0), (ISLAND.x1 - ISLAND.x0) * SCALE, (ISLAND.z1 - ISLAND.z0) * SCALE)
    g.fillStyle = '#2b3438'
    g.fillRect(mx(-HALF - 8), mx(-HALF - 8), (HALF * 2 + 16) * SCALE, (HALF * 2 + 16) * SCALE)
    g.fillStyle = '#5b676a'
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 8; j++)
        g.fillRect(mx(nodeAt(i) + 8), mx(nodeAt(j) + 8), (PITCH - 16) * SCALE, (PITCH - 16) * SCALE)
    for (const r of city.map) {
      g.fillStyle = r.color
      g.fillRect(mx(r.x - r.w / 2), mx(r.z - r.d / 2), r.w * SCALE, r.d * SCALE)
    }
    const line = (pts: { x: number; z: number }[], closed: boolean, w: number, color: string, dash: number[] = []) => {
      g.beginPath()
      pts.forEach((p, i) => (i ? g.lineTo(mx(p.x), mx(p.z)) : g.moveTo(mx(p.x), mx(p.z))))
      if (closed) g.closePath()
      g.setLineDash(dash)
      g.lineWidth = w * SCALE
      g.strokeStyle = color
      g.stroke()
      g.setLineDash([])
    }
    const rail = [
      { x: -312, z: TRACK_Z },
      { x: 152, z: TRACK_Z },
    ]
    line(rail, false, 5, '#1a2124')
    line(rail, false, 3, '#e9e4d6', [7, 7])
    const { loop, ramps } = this.game.highway
    for (const [w, color] of [
      [15, '#10191c'],
      [10, '#d98b3a'],
    ] as const) {
      line(loop.spots, true, w, color)
      for (const r of ramps) line(r.spots, false, w * 0.7, color)
    }
    return c
  }

  private draw(c: HTMLCanvasElement, zoom: number, x: number, z: number, turn: number, names: boolean) {
    const G = this.game
    const dpr = Math.min(2, devicePixelRatio)
    const w = Math.round(c.clientWidth * dpr)
    const h = Math.round(c.clientHeight * dpr)
    if (!w || !h) return
    if (c.width !== w || c.height !== h) {
      c.width = w
      c.height = h
    }
    const g = c.getContext('2d')!
    const k = zoom * dpr
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = '#1b5a63'
    g.fillRect(0, 0, w, h)
    g.translate(w / 2, h / 2)
    g.rotate(turn)
    g.scale(k / SCALE, k / SCALE)
    g.drawImage(this.base, -mx(x), -mx(z))
    g.setTransform(1, 0, 0, 1, 0, 0)

    const cos = Math.cos(turn)
    const sin = Math.sin(turn)
    const at = (px: number, pz: number, pin = false): [number, number, boolean] => {
      const dx = (px - x) * k
      const dz = (pz - z) * k
      let sx = dx * cos - dz * sin
      let sy = dx * sin + dz * cos
      const lx = w / 2 - 11 * dpr
      const ly = h / 2 - 11 * dpr
      const out = Math.abs(sx) > lx || Math.abs(sy) > ly
      if (pin) {
        sx = clamp(sx, -lx, lx)
        sy = clamp(sy, -ly, ly)
      }
      return [w / 2 + sx, h / 2 + sy, out]
    }
    const course = G.missions.course
    if (course?.street) {
      g.beginPath()
      course.path.spots.forEach((s, i) => g[i ? 'lineTo' : 'moveTo'](...(at(s.x, s.z).slice(0, 2) as [number, number])))
      g.closePath()
      g.lineWidth = 6 * dpr
      g.strokeStyle = '#ffb23e'
      g.stroke()
    }
    const dot = (px: number, pz: number, color: string, r: number, pin = false) => {
      const [sx, sy, out] = at(px, pz, pin)
      if (out && !pin) return
      g.beginPath()
      g.arc(sx, sy, r * dpr, 0, 7)
      g.fillStyle = color
      g.fill()
      g.lineWidth = 1.5 * dpr
      g.strokeStyle = '#0c1518'
      g.stroke()
    }
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const icons: [keyof typeof PLACES, string, string][] = [
      ['spray', '塗', '#e58b3a'],
      ['shop', '服', '#8fc7a2'],
      ['hospital', '医', '#e9e4d6'],
      ['police', '警', '#7fb2dc'],
      ['garage', '車', '#f0b429'],
      ['shrine', '神', '#df5a43'],
      ['wheel', '輪', '#d9c7a0'],
      ['lighthouse', '灯', '#d9c7a0'],
      ['pier', '港', '#d9c7a0'],
      ['yard', '倉', '#d9c7a0'],
      ['tune', '改', '#c79be0'],
      ['race', '競', '#ffb23e'],
      ['ramen', '麺', '#ff8f6b'],
      ['arcade', '遊', '#7ff0e0'],
      ['neon', '競', '#ffb23e'],
      ['docks', '競', '#ffb23e'],
      ['ramp', '入', '#7fd0a5'],
      ['ramp2', '入', '#7fd0a5'],
      ['kaigan', '駅', '#e9e4d6'],
      ['minato', '駅', '#e9e4d6'],
    ]
    for (const [p, ch, color] of icons) {
      const P = PLACES[p]
      const [sx, sy, out] = at(P.x, P.z)
      if (out) continue
      g.fillStyle = color
      g.fillRect(sx - 8 * dpr, sy - 8 * dpr, 16 * dpr, 16 * dpr)
      g.fillStyle = '#10191c'
      g.font = `700 ${11 * dpr}px sans-serif`
      g.fillText(ch, sx, sy + dpr)
      if (names) {
        const ty = sy + (p === 'shop' || p === 'wheel' || p === 'tune' ? -18 : 19) * dpr
        g.font = `600 ${13 * dpr}px Inter, sans-serif`
        g.lineWidth = 4 * dpr
        g.strokeStyle = '#10191c'
        g.strokeText(P.label, sx, ty)
        g.fillStyle = '#fff8e8'
        g.fillText(P.label, sx, ty)
      }
    }
    for (const u of G.police.units) {
      const o = u.officer?.h.pos ?? u.d.v.pos
      dot(o.x, o.z, Math.floor(G.time * 5) % 2 ? '#ff4b3a' : '#ffffff', 4)
    }
    if (G.ghost.active) dot(G.ghost.pos.x, G.ghost.pos.z, '#8fe6ff', 4)
    for (const t of G.missions.targets)
      dot(t.x, t.z, { goal: '#56d6e0', contact: '#ffb23e', enemy: '#ff5a43' }[t.kind], 6, true)

    const p = G.player
    const [sx, sy] = at(p.pos.x, p.pos.z)
    g.translate(sx, sy)
    g.rotate(turn + Math.PI - (p.car?.yaw ?? p.human.yaw))
    g.beginPath()
    g.moveTo(0, -9 * dpr)
    g.lineTo(6.5 * dpr, 7 * dpr)
    g.lineTo(0, 3.5 * dpr)
    g.lineTo(-6.5 * dpr, 7 * dpr)
    g.closePath()
    g.fillStyle = '#fff8e8'
    g.strokeStyle = '#0c1518'
    g.lineWidth = 2 * dpr
    g.stroke()
    g.fill()
  }

  drawBig() {
    const c = this.big
    this.draw(c, Math.min(c.clientWidth, c.clientHeight) / 1010, 0, 30, 0, true)
  }

  private spot = new THREE.Vector3()
  private pocket = 0
  private seenFull = new WeakMap<Human, number>()
  private full(h: Human) {
    const most = Math.max(h.health, this.seenFull.get(h) ?? 0)
    this.seenFull.set(h, most)
    return most || 1
  }

  update(dt: number, prompt: string) {
    const G = this.game
    const p = G.player
    this.draw(
      this.mini,
      p.car ? 0.85 - clamp(Math.abs(p.car.speed) / 110, 0, 0.35) : 1.15,
      p.pos.x,
      p.pos.z,
      p.camYaw - Math.PI,
      false,
    )
    this.set('cash', `¥${Math.round(p.money).toLocaleString('en')}`)
    $('health').style.width = `${clamp(p.health, 0, 100)}%`
    $('armor').style.width = `${clamp(p.armor, 0, 100)}%`
    const heat = G.police
    this.show('heat', heat.level > 0)
    $('heat').classList.toggle('lost', heat.level > 0 && !heat.seen)
    $('heat').setAttribute('aria-label', `Wanted level ${heat.level} of 5`)
    ;[...$('heat').children].forEach((e, i) => e.classList.toggle('lit', i < heat.level))
    this.show('speed', !!p.car)
    if (p.car) {
      this.set('kmh', String(Math.round(Math.abs(p.car.speed) * 3.6)))
      this.set('carname', p.car.health <= 0 ? 'Get out!' : p.car.spec.name)
      this.set('radio', STATIONS[G.audio.station])
      $('carhealth').style.width = `${clamp(p.car.health, 0, 100)}%`
    }
    const drift = G.drift
    this.show('drift', drift.score > 40)
    if (drift.score > 40) this.set('drift-n', Math.round(drift.score).toLocaleString('en'))
    this.show('weapon', !p.car && !p.riding)
    this.set('gun', WEAPONS[p.weapon].name)
    this.set('ammo', p.weapon ? String(p.ammo[p.weapon]) : '')
    this.show('cross', !p.car && !p.riding && p.weapon > 0)
    $('cross').classList.toggle('tight', p.aiming)
    $('cross').classList.toggle('hot', !!p.target)
    this.show('lock', !!p.target)
    if (p.target) {
      const h = p.target
      const at = this.spot
        .copy(h.pos)
        .setY(h.pos.y + (h.downFor > 0 ? 0.35 : 1.2))
        .project(G.camera)
      $('lock').style.transform = `translate(${((at.x + 1) / 2) * innerWidth}px, ${((1 - at.y) / 2) * innerHeight}px)`
      $('lock-hp').style.width = `${clamp(h.health / this.full(h), 0, 1) * 100}%`
    }
    this.set('prompt', prompt, true)
    this.show('prompt', !!prompt)
    const m = G.missions
    this.set('objective', heat.level > 0 && !m.active ? 'Get out of sight until the search ends' : m.objective)
    this.show('objective', !!$('objective').textContent)
    const t = m.targets[0]
    const best = m.rival ?? G.best(m.course?.id)
    this.set(
      'distance',
      m.lapClock !== null
        ? best
          ? `${m.rival ? 'Shadow' : 'Best'} ${lapTime(best.time)}`
          : ''
        : t
          ? `${Math.round(dist2(t.x, t.z, p.pos.x, p.pos.z))} m`
          : '',
    )
    this.show('clock', m.clock !== null || m.lapClock !== null)
    if (m.lapClock !== null) {
      this.set('clock', lapTime(m.lapClock).slice(0, -1))
      $('clock').classList.remove('low')
    }
    if (m.clock !== null) {
      this.set('clock', `${Math.floor(m.clock / 60)}:${String(Math.floor(m.clock % 60)).padStart(2, '0')}`)
      $('clock').classList.toggle('low', m.clock < 10)
    }
    const h = G.env.hour
    this.set(
      'hour',
      `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 6) * 10).padStart(2, '0')}`,
    )
    if ((this.toastT -= dt) <= 0) this.show('toast', false)
    if ((this.bannerT -= dt) <= 0) this.show('banner', false)
    if ((this.cashT -= dt) <= 0) this.show('earned', false)
  }

  toast(title: string, text: string, secs = 4) {
    this.set('toast-t', title)
    this.set('toast-p', text)
    this.show('toast', true)
    this.toastT = secs
  }
  banner(title: string, text: string, good: boolean) {
    this.set('banner-t', title)
    this.set('banner-p', text)
    $('banner').classList.toggle('bad', !good)
    this.show('banner', true)
    this.bannerT = 7
  }
  cash(n: number, why: string) {
    // Bundles picked up in quick succession read as one amount.
    const loose = !why && n > 0
    this.pocket = loose ? n + (this.cashT > 0 ? this.pocket : 0) : 0
    if (loose) n = this.pocket
    this.set('earned', `${n < 0 ? '−' : '+'}¥${Math.abs(n)}${why ? ` ${why}` : ''}`)
    $('earned').classList.toggle('minus', n < 0)
    this.show('earned', true)
    this.cashT = 2.6
  }
  hurt() {
    const e = $('hurt')
    e.getAnimations().forEach((a) => a.cancel())
    e.animate([{ opacity: 0.55 }, { opacity: 0 }], 450)
  }
  pulseHeat() {
    $('heat').animate([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], 380)
  }
  scene(title: string, text: string) {
    this.set('scene-t', title)
    this.set('scene-p', text)
    this.show('scene', true)
    setTimeout(() => this.show('scene', false), 3300)
  }
}
