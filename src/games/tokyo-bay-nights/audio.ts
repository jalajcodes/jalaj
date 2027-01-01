import type { Vector3 } from 'three/webgpu'
import { clamp, seeded } from './core'
import { ENGINES, EngineVoice } from './engine'

const hz = (n: number) => 440 * 2 ** ((n - 69) / 12)
export const STATIONS = ['Radio off', 'Bayline FM 84.5', 'Drift Frequency', 'Quiet Pier']

/** A vehicle near enough to hear, placed relative to the listener. */
export interface Heard {
  key: object
  id: string
  /** Metres away, how far to the right from -1 to 1, and metres a second towards the listener. */
  far: number
  side: number
  closing: number
  speed: number
  throttle: number
  top: number
}
interface Passer {
  voice: EngineVoice
  gain: GainNode
  pan: StereoPannerNode
  key: object | null
  since: number
}
const EARSHOT = 48
const SOUND = 343

/** Every sound is synthesised at run time: engines, sirens, impacts, the sea and three generative radio stations. */
export class AudioEngine {
  ctx?: AudioContext
  station = 1
  volume = 0.7
  private master!: GainNode
  private music!: GainNode
  private noise!: AudioBuffer
  private eng?: EngineVoice
  private passers: Passer[] = []
  private ready = false
  private skid?: GainNode
  private road?: GainNode
  private wind?: GainNode
  private siren?: { o: OscillatorNode; g: GainNode }
  private sea?: GainNode
  private rain?: GainNode
  private beat = 0
  private nextT = 0
  private rnd = seeded(5)
  private ear = { x: 0, z: 0 }
  private audible = false

  start() {
    if (this.ctx) return void this.ctx.resume()
    try {
      this.ctx = new AudioContext()
    } catch {
      return
    }
    const c = this.ctx
    const comp = c.createDynamicsCompressor()
    comp.connect(c.destination)
    this.master = c.createGain()
    this.master.gain.value = this.volume
    this.master.connect(comp)
    this.music = c.createGain()
    this.music.gain.value = 0
    this.music.connect(this.master)
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1

    this.eng = new EngineVoice(c, this.master, (loud) => this.burst(5200, 0.28, 0.08 * loud, 'bandpass'))
    // Making all of these in one go would hold up the first frame on a phone.
    const ready = Object.keys(ENGINES)
    const next = () => {
      const id = ready.shift()
      if (!id) {
        this.ready = true
        return
      }
      this.eng!.prepare(id)
      setTimeout(next, 60)
    }
    setTimeout(next, 60)
    this.passers = Array.from({ length: 4 }, () => {
      const gain = c.createGain()
      gain.gain.value = 0
      const pan = c.createStereoPanner()
      gain.connect(pan).connect(this.master)
      return { voice: new EngineVoice(c, gain, undefined, this.eng!.layers), gain, pan, key: null, since: 0 }
    })
    this.skid = this.squeal()
    this.road = this.loop(210, 0.5)
    this.wind = this.loop(900, 0.4)
    this.sea = this.loop(420, 0.4)
    this.rain = this.loop(5200, 0.3)
    const so = c.createOscillator()
    so.type = 'triangle'
    const sg = c.createGain()
    sg.gain.value = 0
    so.connect(sg).connect(this.master)
    so.start()
    this.siren = { o: so, g: sg }
  }

  private loop(freq: number, q: number) {
    const c = this.ctx!
    const s = c.createBufferSource()
    s.buffer = this.noise
    s.loop = true
    const f = c.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.value = freq
    f.Q.value = q
    const g = c.createGain()
    g.gain.value = 0
    s.connect(f).connect(g).connect(this.master)
    s.start()
    return g
  }

  /** Tyres sing a wavering note or two over the scrubbing, rather than hiss. */
  private squeal() {
    const c = this.ctx!
    const g = c.createGain()
    g.gain.value = 0
    g.connect(this.master)
    const s = c.createBufferSource()
    s.buffer = this.noise
    s.loop = true
    const waver = c.createOscillator()
    waver.frequency.value = 5.3
    for (const [freq, q, k] of [
      [780, 14, 2.2],
      [1130, 18, 1.6],
      [420, 1, 0.5],
    ]) {
      const f = c.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.value = freq
      f.Q.value = q
      const sway = c.createGain()
      sway.gain.value = freq * 0.035
      waver.connect(sway).connect(f.frequency)
      const level = c.createGain()
      level.gain.value = k
      s.connect(f).connect(level).connect(g)
    }
    s.start()
    waver.start()
    return g
  }

  setVolume(v: number) {
    this.volume = v
    if (this.ctx) this.master.gain.value = v
  }
  suspend(on: boolean) {
    if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume())
  }

  private burst(
    freq: number,
    dur: number,
    gain: number,
    type: BiquadFilterType = 'lowpass',
    at = 0,
    out: AudioNode = this.master,
  ) {
    const c = this.ctx
    if (!c || gain < 0.004) return
    const t = at || c.currentTime
    const s = c.createBufferSource()
    s.buffer = this.noise
    const f = c.createBiquadFilter()
    f.type = type
    f.frequency.setValueAtTime(freq, t)
    if (type === 'lowpass') f.frequency.exponentialRampToValueAtTime(Math.max(50, freq * 0.12), t + dur)
    const g = c.createGain()
    g.gain.setValueAtTime(gain, t)
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur)
    s.connect(f).connect(g).connect(out)
    s.start(t, Math.random())
    s.stop(t + dur)
  }

  private tone(
    freq: number,
    dur: number,
    gain: number,
    type: OscillatorType = 'sine',
    at = 0,
    out: AudioNode = this.master,
    slide = 1,
    attack = 0.004,
  ) {
    const c = this.ctx
    if (!c || gain < 0.002) return
    const t = at || c.currentTime
    const o = c.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(freq, t)
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur)
    const g = c.createGain()
    g.gain.setValueAtTime(0.0008, t)
    g.gain.exponentialRampToValueAtTime(gain, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur)
    o.connect(g).connect(out)
    o.start(t)
    o.stop(t + dur + 0.02)
  }

  private near(p: Vector3, range = 90) {
    return clamp(1 - Math.hypot(p.x - this.ear.x, p.z - this.ear.z) / range, 0, 1) ** 1.6
  }
  shot(p: Vector3) {
    const k = this.near(p, 160)
    this.burst(4200, 0.22, 0.55 * k)
    this.tone(170, 0.12, 0.4 * k, 'square', 0, undefined, 0.3)
  }
  crash(p: Vector3, force: number) {
    const k = this.near(p) * clamp(force / 14, 0.1, 1)
    this.burst(2600, 0.35, 0.7 * k)
    this.burst(5200, 0.18, 0.25 * k, 'highpass')
    this.tone(85, 0.25, 0.6 * k, 'sine', 0, undefined, 0.5)
  }
  boom(p: Vector3) {
    const k = this.near(p, 240)
    this.burst(1400, 1.5, 1.2 * k)
    this.tone(62, 0.9, 1 * k, 'sine', 0, undefined, 0.4)
  }
  thud(p: Vector3) {
    this.burst(500, 0.14, 0.5 * this.near(p))
  }
  door(p: Vector3, opening: boolean) {
    this.burst(opening ? 1500 : 320, opening ? 0.05 : 0.12, (opening ? 0.18 : 0.42) * this.near(p))
  }
  /** Two notes, lower for a heavier vehicle. A bike has just the one. */
  horn(p: Vector3, mass: number) {
    const k = 0.13 * this.near(p, 70)
    const f = 415 * clamp((1300 / mass) ** 0.55, 0.7, 1.7)
    this.tone(f, 0.38, k, 'square', 0, undefined, 1, 0.02)
    if (mass > 400) this.tone(f * 1.26, 0.38, k, 'square', 0, undefined, 1, 0.02)
  }
  bell(x: number, z: number) {
    const k = clamp(1 - Math.hypot(x - this.ear.x, z - this.ear.z) / 75, 0, 1)
    this.tone(698, 0.3, 0.09 * k, 'triangle')
    this.tone(1046, 0.22, 0.05 * k, 'triangle')
  }
  blip(note: number, seconds: number) {
    this.tone(hz(note), seconds, 0.09, 'square', (this.ctx?.currentTime ?? 0) + 0.005)
  }
  chime(up = true) {
    const t = this.ctx?.currentTime ?? 0
    ;(up ? [74, 79, 81, 86] : [74, 69, 65]).forEach((n, i) =>
      this.tone(hz(n), 0.35, 0.14, 'triangle', t + i * 0.09 + 0.01),
    )
  }
  tick() {
    this.tone(1200, 0.05, 0.08, 'square')
  }
  radioChatter() {
    const t = this.ctx?.currentTime ?? 0
    this.burst(2400, 0.4, 0.09, 'bandpass', t + 0.05)
    this.tone(980, 0.09, 0.08, 'square', t + 0.45)
  }

  /** Gives the nearest few vehicles an engine each, with the pitch rising as they come and falling as they go. */
  traffic(all: Heard[], loud: number) {
    const c = this.ctx
    if (!c || !this.ready) return
    const t = c.currentTime
    const near = all
      .filter((h) => h.far < EARSHOT)
      .sort((a, b) => a.far - b.far)
      .slice(0, this.passers.length)
    for (const p of this.passers) {
      const h = near.find((n) => n.key === p.key)
      if (h || !p.key) continue
      p.key = null
      p.since = t
      p.gain.gain.setTargetAtTime(0, t, 0.05)
      p.voice.off()
    }
    for (const h of near) {
      // A voice fades right out before another engine takes it over, or the change would click.
      const p = this.passers.find((q) => q.key === h.key) ?? this.passers.find((q) => !q.key && t - q.since > 0.35)
      if (!p) continue
      p.key = h.key
      p.voice.set(h.id, Math.abs(h.speed) / h.top, h.throttle, SOUND / (SOUND - clamp(h.closing, -70, 70)))
      p.gain.gain.setTargetAtTime(loud * (1 - h.far / EARSHOT) ** 1.8, t, 0.08)
      p.pan.pan.setTargetAtTime(clamp(h.side, -1, 1) * 0.8, t, 0.08)
    }
  }

  update(
    x: number,
    z: number,
    car: { id: string; speed: number; throttle: number; top: number; slip: number } | null,
    sirenAt: number,
    shore: number,
    rain: number,
  ) {
    const c = this.ctx
    if (!c || !this.eng) return
    this.ear.x = x
    this.ear.z = z
    const t = c.currentTime
    const set = (p: AudioParam, v: number, k = 0.06) => p.setTargetAtTime(v, t, k)
    if (car) {
      this.eng.set(car.id, Math.abs(car.speed) / car.top, car.throttle)
      const speed = Math.abs(car.speed)
      set(this.skid!.gain, clamp(car.slip * 1.3 - 0.25, 0, 1) * clamp(speed / 6, 0, 1) * 0.2)
      set(this.road!.gain, clamp(speed / 30, 0, 1) * 0.1, 0.15)
      set(this.wind!.gain, clamp(speed / 60, 0, 1.2) ** 2 * 0.07, 0.15)
    } else {
      this.eng.off()
      for (const n of [this.skid, this.road, this.wind]) set(n!.gain, 0)
    }
    set(this.sea!.gain, shore * (0.05 + 0.03 * Math.sin(t * 0.7)), 0.3)
    set(this.rain!.gain, rain * 0.075, 0.3)
    set(this.siren!.g.gain, sirenAt > 0 ? 0.075 * sirenAt : 0, 0.1)
    set(this.siren!.o.frequency, 660 + 230 * Math.sin(t * 1.5), 0.03)
    const on = !!car && this.station > 0
    if (on !== this.audible) {
      this.audible = on
      set(this.music.gain, on ? 0.5 : 0, 0.2)
    }
    if (on) this.schedule(t)
    else this.nextT = 0
  }

  cycle(d = 1) {
    this.station = (this.station + d + STATIONS.length) % STATIONS.length
    this.beat = 0
    this.nextT = 0
    this.burst(3000, 0.18, 0.08, 'bandpass')
    return STATIONS[this.station]
  }

  private schedule(t: number) {
    if (this.nextT < t) this.nextT = t + 0.05
    const bpm = [0, 104, 142, 70][this.station]
    while (this.nextT < t + 0.25) {
      this.sixteenth(this.nextT, this.beat++)
      this.nextT += 60 / bpm / 4
    }
  }

  private sixteenth(t: number, n: number) {
    const m = this.music
    const s = n % 16
    const bar = Math.floor(n / 16)
    const r = this.rnd
    if (this.station === 1) {
      const chords = [
        [57, 60, 64, 67],
        [62, 65, 69, 72],
        [55, 59, 62, 65],
        [60, 64, 67, 71],
      ]
      const ch = chords[Math.floor(bar / 2) % 4]
      if (s % 8 === 0) this.tone(118, 0.2, 0.7, 'sine', t, m, 0.35)
      if (s % 8 === 4) this.burst(2300, 0.14, 0.32, 'bandpass', t, m)
      if (s % 2 === 0) this.burst(7500, 0.04, s % 4 === 2 ? 0.16 : 0.07, 'highpass', t, m)
      if ([0, 3, 6, 10, 13].includes(s))
        this.tone(hz(ch[0] - 24 + (s === 10 ? 12 : 0)), 0.22, 0.34, 'sawtooth', t, m, 1, 0.01)
      if (s === 2 || s === 9) ch.forEach((k) => this.tone(hz(k), 0.34, 0.065, 'triangle', t, m, 1, 0.01))
      if (bar % 4 > 1 && r() < 0.3) this.tone(hz(ch[Math.floor(r() * 4)] + 12), 0.25, 0.08, 'square', t, m)
    } else if (this.station === 2) {
      const root = [45, 45, 41, 43][Math.floor(bar / 2) % 4]
      if (s % 4 === 0) this.tone(135, 0.16, 0.8, 'sine', t, m, 0.3)
      if (s % 8 === 4) this.burst(3000, 0.12, 0.3, 'bandpass', t, m)
      if (s % 4 === 2) this.burst(8500, 0.05, 0.2, 'highpass', t, m)
      if (s % 4) this.tone(hz(root - 12 + (s % 8 === 7 ? 12 : 0)), 0.1, 0.36, 'sawtooth', t, m)
      const riff = [0, 7, 12, 3, 10, 7, 15, 12]
      if (bar % 8 > 1) this.tone(hz(root + 24 + riff[(n * 3) % 8]), 0.12, 0.07, 'sawtooth', t, m)
    } else {
      const scale = [62, 63, 67, 69, 74, 75, 79]
      if (s === 0) [38, 50, 57].forEach((k) => this.tone(hz(k), 3.4, 0.13, 'sine', t, m, 1, 0.8))
      if (s % 4 === 0 && r() < 0.62) {
        const k = scale[Math.floor(r() * scale.length)]
        this.tone(hz(k), 1.6, 0.15, 'triangle', t, m)
        this.tone(hz(k), 1.2, 0.05, 'triangle', t + 0.32, m)
      }
    }
  }
}
