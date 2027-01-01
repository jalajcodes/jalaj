import { clamp } from './core'

interface Engine {
  /** When each cylinder fires, as a share of one full cycle (two turns of the crank), and how hard. */
  fires: [at: number, hard: number][]
  idle: number
  red: number
  /** None means a belt drive, which holds the revs up instead of changing gear. */
  gears: number
  /** How open the exhaust is: the cut-off in Hz at idle, and how much the revs and the throttle add. */
  open: [number, number, number]
  /** Rough noise carried on each firing. */
  grit: number
  level: number
  turbo?: number
  /** Share of top speed at which first gear runs out. */
  first?: number
  /** Uneven running, in cents of pitch. */
  rough: number
  /** Where the exhaust and frame ring, in Hz. */
  body: number
}

const even = (n: number, hard: number[] = [1]): [number, number][] =>
  Array.from({ length: n }, (_, i) => [i / n, hard[i % hard.length]])

export const ENGINES: Record<string, Engine> = {
  // Three small cylinders and a belt.
  kei: {
    fires: even(3, [1, 0.78, 0.9]),
    idle: 900,
    red: 5400,
    gears: 0,
    open: [300, 450, 350],
    grit: 0.1,
    level: 0.8,
    rough: 16,
    body: 210,
  },
  sedan: {
    fires: even(4, [1, 0.84, 0.94, 0.8]),
    idle: 720,
    red: 5400,
    gears: 5,
    open: [220, 380, 360],
    grit: 0.06,
    level: 0.75,
    first: 0.27,
    rough: 9,
    body: 150,
  },
  taxi: {
    fires: even(4, [1, 0.72, 0.9, 0.78]),
    idle: 640,
    red: 4400,
    gears: 4,
    open: [200, 320, 280],
    grit: 0.12,
    level: 0.8,
    first: 0.32,
    rough: 16,
    body: 130,
  },
  // Straight six with a turbo.
  coupe: {
    fires: even(6, [1, 0.82, 0.93, 0.87, 0.97, 0.8]),
    idle: 800,
    red: 6600,
    gears: 5,
    open: [300, 800, 650],
    grit: 0.07,
    level: 0.85,
    turbo: 1,
    first: 0.3,
    rough: 9,
    body: 170,
  },
  // V6 with its banks at ninety degrees, so it fires in uneven pairs.
  sport: {
    fires: [0, 0.125, 1 / 3, 0.458, 2 / 3, 0.792].map((t, i) => [t, i % 2 ? 0.78 : 1]),
    idle: 850,
    red: 7000,
    gears: 6,
    open: [340, 950, 700],
    grit: 0.08,
    level: 0.85,
    first: 0.3,
    rough: 9,
    body: 180,
  },
  roadster: {
    fires: even(4, [1, 0.82, 0.94, 0.86]),
    idle: 900,
    red: 7400,
    gears: 6,
    open: [380, 900, 700],
    grit: 0.1,
    level: 0.8,
    first: 0.3,
    rough: 12,
    body: 200,
  },
  // A cross-plane V8 sends its firings down the two pipes in a lopsided order, which is the burble.
  muscle: {
    fires: even(8, [1, 0.3, 0.95, 1, 0.25, 0.9, 0.35, 0.4]),
    idle: 620,
    red: 5200,
    gears: 4,
    open: [240, 520, 600],
    grit: 0.12,
    level: 1,
    first: 0.34,
    rough: 16,
    body: 110,
  },
  hyper: {
    fires: even(12, [1, 0.8, 0.92, 0.85, 0.96, 0.78]),
    idle: 950,
    red: 7600,
    gears: 7,
    open: [380, 1400, 900],
    grit: 0.06,
    level: 0.85,
    first: 0.3,
    rough: 7,
    body: 220,
  },
  // Diesel.
  van: {
    fires: even(4, [1, 0.7, 0.95, 0.65]),
    idle: 660,
    red: 3400,
    gears: 5,
    open: [260, 380, 320],
    grit: 0.35,
    level: 0.85,
    turbo: 0.4,
    first: 0.26,
    rough: 18,
    body: 140,
  },
  police: {
    fires: even(6, [1, 0.74, 0.9, 0.8]),
    idle: 720,
    red: 6000,
    gears: 5,
    open: [280, 680, 600],
    grit: 0.08,
    level: 0.85,
    turbo: 0.6,
    first: 0.3,
    rough: 10,
    body: 150,
  },
  // A small two-stroke, which fires on every turn of the crank.
  scooter: {
    fires: even(2, [1, 0.85]),
    idle: 1500,
    red: 6400,
    gears: 0,
    open: [520, 500, 350],
    grit: 0.18,
    level: 0.6,
    rough: 30,
    body: 310,
  },
  // Parallel twin with its cranks at 270 degrees.
  naked: {
    fires: [
      [0, 1],
      [0.375, 0.9],
    ],
    idle: 1150,
    red: 8200,
    gears: 6,
    open: [380, 750, 600],
    grit: 0.14,
    level: 0.75,
    first: 0.38,
    rough: 22,
    body: 190,
  },
  superbike: {
    fires: even(4, [1, 0.86, 0.95, 0.9]),
    idle: 1250,
    red: 11000,
    gears: 6,
    open: [480, 1300, 800],
    grit: 0.08,
    level: 0.7,
    first: 0.42,
    rough: 14,
    body: 260,
  },
}

/** The sound of one cycle as harmonics of it: the sum of a short pulse for every firing. */
export function harmonics(e: Engine, n = 128) {
  const real = new Float32Array(n)
  const imag = new Float32Array(n)
  const width = e.fires.length * 3
  for (let h = 1; h < n; h++) {
    const fall = 1 / (1 + (h / width) ** 1.5)
    for (const [at, hard] of e.fires) {
      real[h] += Math.cos(2 * Math.PI * h * at) * hard * fall
      imag[h] += Math.sin(2 * Math.PI * h * at) * hard * fall
    }
  }
  const power = Math.sqrt(real.reduce((t, r, h) => t + r * r + imag[h] ** 2, 0) / 2)
  for (let h = 1; h < n; h++) {
    real[h] /= power
    imag[h] /= power
  }
  return { real, imag }
}

/** Revs on a belt drive, which follow the throttle more than the road. */
export const belt = (e: Engine, v: number, throttle: number) =>
  e.idle +
  (e.red - e.idle) * clamp(Math.abs(throttle) * (v < 0.02 ? 0.25 : 0.4) + (v < 0.02 ? 0 : 0.25 + v * 0.3), 0, 1)

const reach = (e: Engine, gear: number) => e.first! * (1.06 / e.first!) ** ((gear - 1) / (e.gears - 1))

/** The gear a rider would be in, changing up early on a light throttle and late on a full one. */
export function shift(e: Engine, v: number, throttle: number, gear: number) {
  const eager = 0.62 + 0.38 * Math.abs(throttle)
  if (gear < e.gears && v > reach(e, gear) * eager) return gear + 1
  if (gear > 1 && v < reach(e, gear - 1) * eager * 0.75) return gear - 1
  return gear
}

/** Revs in a gear: tied to the road speed, except when pulling away on the clutch. */
export const geared = (e: Engine, v: number, throttle: number, gear: number) =>
  clamp((e.red * v) / reach(e, gear), e.idle + (gear === 1 ? Math.abs(throttle) * 0.3 * (e.red - e.idle) : 0), e.red)

/** One running engine, which takes on the sound of whichever vehicle it is in. */
export class EngineVoice {
  private osc: OscillatorNode
  private pipe: BiquadFilterNode
  private out: GainNode
  private grit: GainNode
  private whine: OscillatorNode
  private whineGain: GainNode
  private waves = new Map<string, PeriodicWave>()
  private id = ''
  private boost = 0
  private at = 0
  private gear = 1
  private changed = -1
  private rpm = 0
  private wander: GainNode
  private body: BiquadFilterNode

  constructor(
    private c: BaseAudioContext,
    to: AudioNode,
    noise: AudioBuffer,
    private vent: (loud: number) => void = () => {},
  ) {
    this.out = c.createGain()
    this.out.gain.value = 0
    this.out.connect(to)
    this.pipe = c.createBiquadFilter()
    this.pipe.type = 'lowpass'
    this.pipe.Q.value = 0.6
    this.body = c.createBiquadFilter()
    this.body.type = 'peaking'
    this.body.Q.value = 1.1
    this.body.gain.value = 7
    this.pipe.connect(this.body).connect(this.out)
    this.osc = c.createOscillator()
    this.osc.connect(this.pipe)

    // The firings themselves open and close the noise, so it rattles in time.
    const hiss = c.createBufferSource()
    hiss.buffer = noise
    hiss.loop = true
    const band = c.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 1900
    band.Q.value = 0.7
    const gate = c.createGain()
    gate.gain.value = 0
    this.osc.connect(gate.gain)
    this.grit = c.createGain()
    this.grit.gain.value = 0
    hiss.connect(band).connect(gate).connect(this.grit).connect(this.out)

    const drift = c.createBiquadFilter()
    drift.type = 'lowpass'
    drift.frequency.value = 14
    this.wander = c.createGain()
    this.wander.gain.value = 0
    hiss.connect(drift).connect(this.wander).connect(this.osc.detune)

    this.whine = c.createOscillator()
    this.whineGain = c.createGain()
    this.whineGain.gain.value = 0
    this.whine.connect(this.whineGain).connect(this.out)
    for (const s of [this.osc, hiss, this.whine]) s.start()
  }

  set(id: string, v: number, throttle: number, t = this.c.currentTime) {
    const e = ENGINES[id] ?? ENGINES.sedan
    const snap = id !== this.id
    if (snap) {
      this.id = id
      this.boost = 0
      this.gear = 1
      this.rpm = 0
      this.body.frequency.value = e.body
      // The noise loses most of its strength to the filter that slows it down.
      this.wander.gain.value = e.rough * 25
      let w = this.waves.get(id)
      if (!w) {
        const { real, imag } = harmonics(e)
        this.waves.set(id, (w = this.c.createPeriodicWave(real, imag, { disableNormalization: true })))
      }
      this.osc.setPeriodicWave(w)
    }
    const to = (p: AudioParam, x: number, k = 0.06) => p.setTargetAtTime(x, t, snap ? 0.005 : k)
    const dt = clamp(t - this.at, 0, 0.1)
    this.at = t
    // Braking shuts the throttle. Only once stopped does a negative one mean backing up.
    if (v > 0.03) throttle = Math.max(0, throttle)
    let push = Math.abs(throttle)
    let rpm = 0
    if (e.first) {
      const gear = t - this.changed > 0.3 || snap ? shift(e, v, throttle, this.gear) : this.gear
      if (gear !== this.gear) this.changed = t
      this.gear = gear
      rpm = geared(e, v, throttle, gear)
      // The driver shuts the throttle for the moment it takes to change gear.
      if (t - this.changed < 0.09) push *= 0.25
    } else rpm = belt(e, v, throttle)
    // Small engines spin up and down quickly, big ones less so, and none in an instant.
    rpm = this.rpm = this.rpm ? this.rpm + (rpm - this.rpm) * (1 - Math.exp(-dt * (e.red > 8000 ? 11 : 8))) : rpm
    const high = rpm / e.red
    to(this.osc.frequency, rpm / 120)
    to(this.pipe.frequency, e.open[0] + e.open[1] * high + e.open[2] * push)
    to(this.grit.gain, e.grit * (0.5 + push * 0.5))
    this.out.gain.setTargetAtTime(e.level * (0.04 + 0.045 * push + 0.015 * high), t, 0.06)

    const want = e.turbo ? push * clamp((high - 0.3) * 2, 0, 1) : 0
    if (this.boost > 0.5 && push < 0.15) {
      this.vent(e.turbo! * this.boost)
      this.boost = 0
    }
    this.boost += (want - this.boost) * (1 - Math.exp(-dt * 2.2))
    to(this.whine.frequency, 2200 + this.boost * 3600)
    to(this.whineGain.gain, (e.turbo ?? 0) * this.boost ** 2 * 0.02)
  }

  off(t = this.c.currentTime) {
    this.out.gain.setTargetAtTime(0, t, 0.06)
    this.boost = 0
  }
}
