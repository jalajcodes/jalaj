import type { Game, Lap } from './game'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const PLACE = ['', '1st', '2nd', '3rd', '4th']
const OFFLINE = 'Online times are not available right now.'

export const lapTime = (t: number) => {
  const c = Math.round(t * 100)
  return `${Math.floor(c / 6000)}:${((c % 6000) / 100).toFixed(2).padStart(5, '0')}`
}

interface Online {
  name: string
  time: number
  car: string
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

  constructor(
    private game: Game,
    private memory: Memory,
  ) {
    this.name = memory.get('name', '')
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

  finish(lap: Lap) {
    this.lap = lap
  }

  open() {
    const { lap } = this
    const { laps } = this.game
    $('laps-t').textContent = lap ? `${PLACE[lap.place]} · ${lapTime(lap.time)}` : 'Lap times'
    $('lap-form').hidden = !lap
    $<HTMLInputElement>('racer').value = this.name
    this.say(lap && laps[0] === lap && laps.length > 1 ? 'Your fastest lap yet.' : '')
    this.list(
      'my-laps',
      laps.map((l) => [lapTime(l.time), l.car, PLACE[l.place], l === lap]),
      'Finish a lap of the Bay Loop to set a time.',
    )
    this.list('all-laps', [], 'Loading the times')
    void this.load()
    // Not the form: keys still held from driving would be typed into it.
    $('laps-t').focus()
  }

  private say(text: string) {
    $('lap-msg').textContent = text
  }

  private async load() {
    try {
      const r = await fetch('/api/laps', { cache: 'no-store' })
      if (!r.ok) throw new Error(String(r.status))
      this.everyone(((await r.json()) as { laps: Online[] }).laps)
    } catch {
      this.list('all-laps', [], OFFLINE)
    }
  }

  private everyone(laps: Online[]) {
    const me = this.name.toLowerCase()
    this.list(
      'all-laps',
      laps.slice(0, 10).map((l) => [lapTime(l.time / 1000), l.name, l.car, !!me && l.name.toLowerCase() === me]),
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
      this.everyone(d.laps)
      $('laps-t').focus()
    } catch {
      this.say('Your time could not be posted. Check your connection and try again.')
    } finally {
      button.disabled = false
    }
  }

  private list(id: string, rows: [string, string, string, boolean][], empty: string) {
    $(`${id}-none`).textContent = rows.length ? '' : empty
    $(id).replaceChildren(
      ...rows.map(([time, who, note, mark], i) => {
        const li = document.createElement('li')
        li.classList.toggle('new', mark)
        for (const text of [String(i + 1), time, who, note]) {
          const s = document.createElement('span')
          s.textContent = text
          li.append(s)
        }
        return li
      }),
    )
  }
}
