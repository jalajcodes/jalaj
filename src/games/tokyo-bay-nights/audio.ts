import type { Vector3 } from 'three/webgpu'
import { clamp, seeded } from './core'

const hz = (n: number) => 440 * 2 ** ((n - 69) / 12)
export const STATIONS = ['Radio off', 'Bayline FM 84.5', 'Drift Frequency', 'Quiet Pier']

/** Every sound is synthesised at run time: engines, sirens, impacts, the sea and three generative radio stations. */
export class AudioEngine {
  ctx?: AudioContext
  station = 1
  volume = 0.7
  private master!: GainNode
  private music!: GainNode
  private noise!: AudioBuffer
  private eng?: { a: OscillatorNode; b: OscillatorNode; f: BiquadFilterNode; g: GainNode }
  private skid?: GainNode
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

    const f = c.createBiquadFilter()
    f.type = 'lowpass'
    const g = c.createGain()
    g.gain.value = 0
    const a = c.createOscillator()
    a.type = 'sawtooth'
    const b = c.createOscillator()
    b.type = 'square'
    a.connect(f)
    b.connect(f)
    f.connect(g).connect(this.master)
    a.start()
    b.start()
    this.eng = { a, b, f, g }
    this.skid = this.loop(1500, 2.5)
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
  horn(p: Vector3) {
    const k = 0.13 * this.near(p, 70)
    this.tone(415, 0.38, k, 'square', 0, undefined, 1, 0.02)
    this.tone(523, 0.38, k, 'square', 0, undefined, 1, 0.02)
  }
  bell(x: number, z: number) {
    const k = clamp(1 - Math.hypot(x - this.ear.x, z - this.ear.z) / 75, 0, 1)
    this.tone(698, 0.3, 0.09 * k, 'triangle')
    this.tone(1046, 0.22, 0.05 * k, 'triangle')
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

  update(
    x: number,
    z: number,
    car: { speed: number; throttle: number; top: number; slip: number; heavy: boolean } | null,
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
      const v = Math.abs(car.speed) / car.top
      const gears = [0, 0.14, 0.3, 0.5, 0.74, 1.2]
      let i = 0
      while (v > gears[i + 1] && i < 4) i++
      const rpm = 0.25 + 0.75 * clamp((v - gears[i] * 0.72) / (gears[i + 1] - gears[i] * 0.72), 0, 1)
      const f = (car.heavy ? 46 : 58) + rpm * (car.heavy ? 90 : 150)
      set(this.eng.a.frequency, f)
      set(this.eng.b.frequency, f * 0.502)
      set(this.eng.f.frequency, 220 + rpm * 900 + Math.abs(car.throttle) * 700)
      set(this.eng.g.gain, 0.05 + Math.abs(car.throttle) * 0.055)
      set(this.skid!.gain, car.slip * 0.24)
    } else {
      set(this.eng.g.gain, 0)
      set(this.skid!.gain, 0)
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
