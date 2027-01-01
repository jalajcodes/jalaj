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
  /** Rushing air in each firing. */
  grit: number
  level: number
  turbo?: number
  /** Share of top speed at which first gear runs out. */
  first?: number
  /** How much one firing differs from the next. */
  rough: number
  /** The note the exhaust pipe rings at, in Hz. */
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

Object.assign(ENGINES, {
  // A marine V8 breathing out just above the water.
  runabout: { ...ENGINES.muscle, gears: 0, red: 4600, grit: 0.25, level: 0.9, body: 120 },
  jetski: { ...ENGINES.scooter, red: 7600, idle: 1400, grit: 0.35, level: 0.7, body: 240 },
  trawler: { ...ENGINES.van, gears: 0, idle: 420, red: 1900, turbo: undefined, level: 1, body: 95 },
})

const RATE = 24000

/**
 * A second or so of an engine held at steady revs, as a seamless loop. Every firing is a puff of pressure with some
 * rushing air in it, no two quite alike, sent down an exhaust pipe that echoes.
 */
export function bake(e: Engine, rpm: number) {
  const cycles = Math.max(8, Math.round(rpm / 120))
  const length = (120 / rpm) * RATE
  const n = Math.round(cycles * length)
  const raw = new Float32Array(n)
  const decay = Math.max(0.0009, (0.3 * 120) / rpm / e.fires.length) * RATE
  const rise = 0.0005 * RATE
  for (let c = 0; c < cycles; c++) {
    for (const [at, hard] of e.fires) {
      const late = (Math.random() - 0.5) * 0.0006 * e.rough
      const size = hard * (1 + (Math.random() - 0.5) * 0.022 * e.rough)
      const from = (c + at + late) * length
      const first = Math.ceil(from)
      for (let k = first; k < from + decay * 6; k++) {
        const t = k - from
        const puff = size * (1 - Math.exp(-t / rise)) * Math.exp(-t / decay)
        raw[((k % n) + n) % n] += puff * (1 + (Math.random() * 2 - 1) * (0.25 + e.grit * 3))
      }
    }
  }
  const echo = Math.round(RATE / (2 * e.body))
  const pipe = new Float32Array(echo)
  const out = new Float32Array(n)
  const edge = 1 - Math.exp((-2 * Math.PI * (e.open[0] + e.open[1] + e.open[2]) * 1.9) / RATE)
  const floor = 1 - Math.exp((-2 * Math.PI * 35) / RATE)
  let dull = 0
  let low = 0
  let soft = 0
  // The first time round only fills the pipe, so that the end of the loop runs into its start.
  for (let pass = 0, at = 0; pass < 2; pass++) {
    for (let k = 0; k < n; k++) {
      dull += (pipe[at] - dull) * 0.45
      const x = raw[k] - dull * 0.62
      pipe[at] = x
      at = (at + 1) % echo
      low += (x - low) * floor
      soft += (x - low - soft) * edge
      out[k] = soft
    }
  }
  const loud = Math.sqrt(out.reduce((t, x) => t + x * x, 0) / n)
  for (let k = 0; k < n; k++) out[k] = Math.tanh((out[k] / loud) * 0.8)
  return out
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

interface Layer {
  rpm: number
  buffer: AudioBuffer
}
interface Playing {
  rpm: number
  source: AudioBufferSourceNode
  gain: GainNode
}

/** One running engine, which takes on the sound of whichever vehicle it is in. */
export class EngineVoice {
  private pipe: BiquadFilterNode
  private out: GainNode
  private playing: Playing[] = []
  private id = ''
  private boost = 0
  private at = 0
  private gear = 1
  private changed = -1
  private rpm = 0

  constructor(
    private c: BaseAudioContext,
    to: AudioNode,
    private vent: (loud: number) => void = () => {},
    /** Shared between voices, as making these recordings is the slow part. */
    readonly layers = new Map<string, Layer[]>(),
  ) {
    this.out = c.createGain()
    this.out.gain.value = 0
    this.out.connect(to)
    this.pipe = c.createBiquadFilter()
    this.pipe.type = 'lowpass'
    this.pipe.Q.value = 0.5
    this.pipe.connect(this.out)
  }

  /** Recordings of one engine at a few speeds, close enough together that stretching one to the next sounds natural. */
  prepare(id: string) {
    let layers = this.layers.get(id)
    if (layers) return layers
    const e = ENGINES[id] ?? ENGINES.sedan
    const steps = Math.ceil(Math.log(e.red / e.idle) / Math.log(1.6))
    layers = Array.from({ length: steps + 1 }, (_, i) => {
      const rpm = e.idle * (e.red / e.idle) ** (i / steps)
      const sound = bake(e, rpm)
      const buffer = this.c.createBuffer(1, sound.length, RATE)
      buffer.copyToChannel(sound, 0)
      return { rpm, buffer }
    })
    this.layers.set(id, layers)
    return layers
  }

  private swap(id: string, t: number) {
    for (const p of this.playing) p.source.stop(t)
    this.playing = this.prepare(id).map(({ rpm, buffer }) => {
      const source = this.c.createBufferSource()
      source.buffer = buffer
      source.loop = true
      const gain = this.c.createGain()
      gain.gain.value = 0
      source.connect(gain).connect(this.pipe)
      source.start(t)
      return { rpm, source, gain }
    })
  }

  set(id: string, v: number, throttle: number, pitch = 1, t = this.c.currentTime) {
    const e = ENGINES[id] ?? ENGINES.sedan
    const snap = id !== this.id
    if (snap) {
      this.id = id
      this.boost = 0
      this.gear = 1
      this.rpm = 0
      this.swap(id, t)
    }
    const to = (p: AudioParam, x: number, k = 0.05) => (snap ? p.setValueAtTime(x, t) : p.setTargetAtTime(x, t, k))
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
    // All layers turn at the same engine speed, heard or not, which keeps their firings in step with each other.
    const gap = Math.log(this.playing[1].rpm / this.playing[0].rpm)
    for (const p of this.playing) {
      to(p.source.playbackRate, (rpm / p.rpm) * pitch)
      const away = Math.abs(Math.log(rpm / p.rpm)) / gap
      to(p.gain.gain, away < 1 ? Math.cos((away * Math.PI) / 2) ** 2 : 0)
    }
    to(this.pipe.frequency, 1.9 * (e.open[0] + e.open[1] * high + e.open[2] * push))
    this.out.gain.setTargetAtTime(e.level * (0.085 + 0.12 * push + 0.05 * high), t, 0.06)

    const want = e.turbo ? push * clamp((high - 0.3) * 2, 0, 1) : 0
    if (this.boost > 0.5 && push < 0.15) {
      this.vent(e.turbo! * this.boost)
      this.boost = 0
    }
    this.boost += (want - this.boost) * (1 - Math.exp(-dt * 2.2))
  }

  off(t = this.c.currentTime) {
    this.out.gain.setTargetAtTime(0, t, 0.06)
    this.boost = 0
  }
}
