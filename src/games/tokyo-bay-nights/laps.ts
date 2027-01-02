import type { Game, Lap } from './game'
import type { Rival } from './ghost'
import { TRACKS, trackOf } from './tracks'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const PLACE = ['', '1st', '2nd', '3rd', '4th']
const OFFLINE = 'Online times are not available right now.'

export const lapTime = (t: number) => {
  const c = Math.round(t * 100)
  return `${Math.floor(c / 6000)}:${((c % 6000) / 100).toFixed(2).padStart(5, '0')}`
}

interface Online {
  id: number
  name: string
  time: number
  car: string
  /** 1 when the lap was recorded, so it can be raced. */
  ghost: number
}
interface Row {
  time: string
  who: string
  note: string
  mark: boolean
  race?: () => void
}
interface Memory {
  get(k: string, d: string): string
  set(k: string, v: string): void
}

/** The lap times screen: this browser's best laps, everyone's, and a form to post the lap just driven. */
export class Laps {
  /** Asked for when a race starts; the server only takes a lap that belongs to one. */
  private run: Promise<string | null> = Promise.resolve(null)
  /** The last lap driven, until it is posted. */
  private lap: Lap | null = null
  private name: string
  private rival?: Rival
  private track = 'loop'

  constructor(
    private game: Game,
    private memory: Memory,
    private play: () => void,
  ) {
    this.name = memory.get('name', '')
    $('lap-tracks').replaceChildren(
      ...TRACKS.map(({ id, name }) => {
        const b = document.createElement('button')
        b.textContent = name
        b.dataset.track = id
        b.addEventListener('click', () => this.show(id))
        return b
      }),
    )
    $('lap-form').addEventListener('submit', (e) => {
      e.preventDefault()
      void this.post()
    })
  }

  start() {
    this.lap = null
    this.run = fetch('/api/laps/start', { method: 'POST' })
      .then(async (r) => (r.ok ? ((await r.json()) as { runId: string }).runId : null))
      .catch(() => null)
  }

  finish(lap: Lap, rival?: Rival) {
    this.lap = lap
    this.rival = rival
  }

  open() {
    const { lap } = this
    if (lap) this.track = lap.track ?? 'loop'
    const laps = this.game.lapsOn(this.track)
    $('laps-t').textContent = lap ? [PLACE[lap.place], lapTime(lap.time)].filter(Boolean).join(' · ') : 'Lap times'
    $('lap-form').hidden = !lap
    $<HTMLInputElement>('racer').value = this.name
    this.say(
      [lap && this.rival && this.verdict(lap, this.rival), lap && laps[0] === lap && laps[1] && 'Your fastest lap yet.']
        .filter(Boolean)
        .join(' '),
    )
    this.show(this.track)
    // Not the form: keys still held from driving would be typed into it.
    $('laps-t').focus()
  }

  private show(track: string) {
    this.track = track
    const { lap } = this
    const laps = this.game.lapsOn(track)
    $('lap-tracks')
      .querySelectorAll('button')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.track === track)))
    this.list(
      'my-laps',
      laps.map(({ time, car, place, tape }, i) => ({
        time: lapTime(time),
        who: car,
        note: PLACE[place],
        mark: laps[i] === lap,
        race: tape ? () => void this.race({ name: 'your lap', time, car, tape, track }) : undefined,
      })),
      `Finish a lap of the ${trackOf(track)!.name} to set a time.`,
    )
    this.list('all-laps', [], 'Loading the times')
    void this.load()
  }

  private verdict(lap: Lap, rival: Rival) {
    const gap = lap.time - rival.time
    return gap < 0 ? `You beat ${rival.name} by ${(-gap).toFixed(2)} s.` : `${gap.toFixed(2)} s behind ${rival.name}.`
  }

  /** A posted lap to race, from a link to the game. Null when it cannot be had. */
  async linked(id: string): Promise<Rival | null> {
    try {
      // Browsers may still hold an older answer that is only the recording.
      const r = await fetch(`/api/laps/${id}/ghost`, { cache: 'no-cache', signal: AbortSignal.timeout(6000) })
      if (!r.ok) return null
      const lap = (await r.json()) as Rival
      return trackOf(lap.track) && lap.name ? { ...lap, time: lap.time / 1000 } : null
    } catch {
      return null
    }
  }

  /** Fetches the recording when it is someone else's, then starts the race. */
  private async race(rival: Omit<Rival, 'tape'> & { tape?: string; id?: number }) {
    const { missions } = this.game
    if (!missions.free) return this.say('Finish your job and lose the police before a shadow race.')
    let { tape } = rival
    if (!tape) {
      this.say('Loading the shadow')
      try {
        const r = await fetch(`/api/laps/${rival.id}/ghost`)
        if (r.ok) tape = ((await r.json()) as { tape: string }).tape
      } catch {}
    }
    // The player may have closed the screen while it was loading.
    if (document.body.dataset.mode !== 'laps') return
    if (!tape || !missions.race({ ...rival, tape })) return this.say('That shadow could not be loaded. Try another.')
    this.play()
  }

  private say(text: string) {
    $('lap-msg').textContent = text
    if (text) $('lap-msg').scrollIntoView({ block: 'nearest' })
  }

  private async load() {
    const { track } = this
    try {
      const r = await fetch(`/api/laps?track=${track}`, { cache: 'no-store' })
      if (!r.ok) throw new Error(String(r.status))
      const { laps } = (await r.json()) as { laps: Online[] }
      if (track === this.track) this.everyone(laps)
    } catch {
      if (track === this.track) this.list('all-laps', [], OFFLINE)
    }
  }

  private everyone(laps: Online[]) {
    const { track } = this
    const me = this.name.toLowerCase()
    this.list(
      'all-laps',
      laps.slice(0, 10).map(({ id, time, name, car, ghost }) => ({
        time: lapTime(time / 1000),
        who: name,
        note: car,
        mark: !!me && name.toLowerCase() === me,
        race: ghost ? () => void this.race({ id, name, time: time / 1000, car, track }) : undefined,
      })),
      'Nobody has posted a time yet. Be the first.',
    )
  }

  private async post() {
    const { lap } = this
    if (!lap) return
    const button = $<HTMLButtonElement>('lap-post')
    button.disabled = true
    this.say('Posting your time')
    try {
      const runId = await this.run
      if (!runId) return this.say(`${OFFLINE} Your lap is saved in this browser.`)
      const r = await fetch('/api/laps', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          runId,
          name: $<HTMLInputElement>('racer').value,
          time: Math.round(lap.time * 1000),
          car: lap.car,
          track: lap.track,
          tape: lap.tape,
        }),
      })
      const d = (await r.json()) as { error?: string; name: string; best: number; rank: number; laps: Online[] }
      if (!r.ok) return this.say(d.error ?? 'Your time could not be posted. Try again.')
      this.memory.set('name', (this.name = d.name))
      this.lap = null
      $('lap-form').hidden = true
      const slower = d.best < Math.round(lap.time * 1000)
      this.say(
        slower
          ? `Posted. Your best is still ${lapTime(d.best / 1000)}, number ${d.rank} of everyone.`
          : `Posted. You are number ${d.rank} of everyone.`,
      )
      if (this.track === lap.track) this.everyone(d.laps)
      $('laps-t').focus()
    } catch {
      this.say('Your time could not be posted. Check your connection and try again.')
    } finally {
      button.disabled = false
    }
  }

  private list(id: string, rows: Row[], empty: string) {
    $(`${id}-none`).textContent = rows.length ? '' : empty
    $(id).replaceChildren(
      ...rows.map(({ time, who, note, mark, race }, i) => {
        const li = document.createElement('li')
        li.classList.toggle('new', mark)
        const add = (tag: string, text: string) => {
          const e = document.createElement(tag)
          e.textContent = text
          return e
        }
        const about = add('span', who)
        if (note) about.append(add('small', note))
        li.append(add('span', String(i + 1)), add('span', time), about)
        if (race) {
          const b = add('button', 'Race')
          b.setAttribute('aria-label', `Race the shadow of ${who}, ${time}`)
          b.addEventListener('click', race)
          li.append(b)
        }
        return li
      }),
    )
  }
}
