// "Shoot the page": an Asteroids-style game that runs over whatever page you are on. Bullets destroy the words
// and letters of the real page; a few drifting rocks add the classic danger. Loaded only when you start it.
// Exiting reloads the page, which puts every word back.

interface Rock { x: number; y: number; vx: number; vy: number; size: 1 | 2 | 3; r: number; shape: number[]; rot: number; vr: number }
interface Bullet { x: number; y: number; px: number; py: number; vx: number; vy: number; life: number }
interface Bit { x: number; y: number; vx: number; vy: number; life: number; color: string }

const TAU = Math.PI * 2
const RADIUS = { 1: 14, 2: 26, 3: 44 } as const
const POINTS = { 1: 100, 2: 50, 3: 20 } as const
// [data-live] and [data-count] change or hide their own text during a game, so it cannot be used as targets.
const SKIP = '[data-live],[data-count],script,style,noscript,svg,canvas,textarea,input,select,option,.sr-only,.ci,[data-asteroids],#preloader'
const BEST_KEY = 'jj-asteroids-best'
const SOUND_KEY = 'jj-asteroids-sound'
let active = false

export function startAsteroids() {
  if (active) return
  if (document.documentElement.classList.contains('intro-run')) return
  active = true

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  const touch = matchMedia('(pointer: coarse)').matches
  const css = getComputedStyle(document.documentElement)
  const col = (name: string) => css.getPropertyValue(name).trim()
  let best = 0
  try { best = Number(localStorage.getItem(BEST_KEY)) || 0 } catch {}

  // ---- turn the page's text into targets ----
  document.querySelectorAll('[data-reveal]').forEach((el) => el.classList.add('in'))
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT
      const p = n.parentElement
      return !p || p.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    },
  })
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  for (const node of nodes) {
    const frag = document.createDocumentFragment()
    for (const part of node.nodeValue!.split(/(\s+)/)) {
      if (!part) continue
      if (/^\s+$/.test(part)) frag.append(part)
      else {
        const s = document.createElement('span')
        s.className = 'sh-w'
        s.textContent = part
        frag.append(s)
      }
    }
    node.replaceWith(frag)
  }
  const targets = [...document.querySelectorAll<HTMLElement>('.sh-w, .ci')].filter((el) => el.getClientRects().length > 0)
  const total = Math.max(1, targets.length)
  let destroyed = 0

  // ---- overlay ----
  const root = document.createElement('div')
  root.setAttribute('data-asteroids', '')
  root.style.cssText = 'position:fixed;inset:0;z-index:2147483000;pointer-events:none'
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'
  root.append(canvas)
  const ctx = canvas.getContext('2d')!
  const status = document.createElement('p')
  status.setAttribute('role', 'status')
  status.className = 'sr-only'
  root.append(status)
  // One bar for everything: score, keys and buttons. The play area ends at its top edge (see `floor`), so nothing
  // flies behind it. On touch screens it sits above the thumb buttons.
  const MONO = 'var(--font-jetbrains), ui-monospace, monospace'
  const make = (tag: string, css: string, text = '', parent?: HTMLElement) => {
    const el = document.createElement(tag)
    el.style.cssText = css
    el.textContent = text
    parent?.append(el)
    return el
  }
  const bar = make('div', `position:absolute;left:50%;bottom:${touch ? 90 : 16}px;transform:translateX(-50%);box-sizing:border-box;width:max-content;max-width:calc(100vw - 20px);display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px ${touch ? 12 : 26}px;padding:${touch ? '8px 12px' : '12px 20px'};border-radius:18px;border:2px solid var(--brand);background:var(--bg);color:var(--fg);box-shadow:0 10px 40px rgb(0 0 0 / .45);font-family:${MONO};pointer-events:none`)
  const stats = make('div', `display:flex;gap:${touch ? 12 : 24}px`, '', bar)
  const stat = (label: string, minWidth: number) => {
    const box = make('div', `min-width:${minWidth}px`, '', stats)
    make('div', 'font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)', label, box)
    return make('div', 'font-size:18px;line-height:1.25;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums', '', box)
  }
  const hudScore = stat('Score', 44)
  const hudLives = stat('Lives', 44)
  hudLives.style.color = 'var(--brand)'
  const hudPage = stat('Cleared', 44)
  const hudBest = touch ? null : stat('Best', 44)
  if (!touch) {
    const hints = make('div', 'display:flex;gap:14px;font-size:13px;color:var(--muted);white-space:nowrap', '', bar)
    for (const [key, does] of [['← →', 'turn'], ['↑', 'thrust'], ['Space', 'fire']]) {
      const hint = make('span', '', '', hints)
      make('kbd', 'margin-right:6px;padding:2px 7px;border:1px solid var(--line);border-radius:6px;background:var(--bg-soft);color:var(--fg);font:inherit', key, hint)
      hint.append(does)
    }
  }
  const buttons = make('div', 'display:flex;gap:8px', '', bar)
  const pill = (label: string) => {
    const b = make('button', `pointer-events:auto;cursor:pointer;font:600 13px var(--font-jetbrains), ui-monospace, monospace;padding:7px ${touch ? 10 : 12}px;border-radius:999px;border:1px solid var(--line);background:var(--bg-soft);color:var(--fg);white-space:nowrap`, label, buttons) as HTMLButtonElement
    b.type = 'button'
    return b
  }
  const soundLabel = (on: boolean) => (touch ? `♪ ${on ? 'on' : 'off'}` : `Sound ${on ? 'on' : 'off'} (M)`)
  const soundBtn = pill(soundLabel(true))
  if (touch) soundBtn.setAttribute('aria-label', 'Sound')
  const exitBtn = pill(touch ? 'Exit' : 'Exit (Esc)')
  exitBtn.style.background = exitBtn.style.borderColor = 'var(--brand)'
  exitBtn.style.color = 'var(--brand-ink)'
  root.append(bar)
  document.body.append(root)
  // Keep the scrollbar's space, or the whole page jumps sideways when it goes away.
  document.documentElement.style.scrollbarGutter = 'stable'
  document.documentElement.style.overflow = 'hidden'
  document.body.style.userSelect = 'none'
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  status.textContent = 'Shoot the page started. Use the arrow keys to fly, space to fire, escape to exit.'


  // ---- sound: synthesised with Web Audio, so there are no audio files to download ----
  let soundOn = true
  try { soundOn = localStorage.getItem(SOUND_KEY) !== 'off' } catch {}
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  let ac: AudioContext | null = null
  let master: GainNode | null = null
  let noiseBuf: AudioBuffer | null = null
  let rumble: GainNode | null = null
  try {
    if (AC) {
      ac = new AC()
      master = ac.createGain()
      master.gain.value = 0.28
      master.connect(ac.destination)
      const len = Math.floor(ac.sampleRate * 1.5)
      noiseBuf = ac.createBuffer(1, len, ac.sampleRate)
      const d = noiseBuf.getChannelData(0)
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    }
  } catch { ac = null }
  // Browsers only let audio start after a click or key press, so wake it on any input.
  const awake = () => { if (ac && ac.state === 'suspended') void ac.resume().catch(() => {}) }
  const can = () => !!ac && !!master && soundOn && ac.state === 'running'
  const tone = (type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) => {
    if (!can()) return
    const t = ac!.currentTime + delay
    const o = ac!.createOscillator(), g = ac!.createGain()
    o.type = type
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur)
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(master!)
    o.start(t)
    o.stop(t + dur + 0.03)
  }
  const noise = (dur: number, vol: number, from: number, to: number, delay = 0) => {
    if (!can() || !noiseBuf) return
    const t = ac!.currentTime + delay
    const src = ac!.createBufferSource(), f = ac!.createBiquadFilter(), g = ac!.createGain()
    src.buffer = noiseBuf
    f.type = 'lowpass'
    f.frequency.setValueAtTime(from, t)
    f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur)
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    src.connect(f).connect(g).connect(master!)
    src.start(t)
    src.stop(t + dur + 0.03)
  }
  // The engine rumble is one looping, filtered noise whose volume follows the thrust key.
  const thrustSound = (on: boolean) => {
    if (!ac || !master) return
    if (!can()) { rumble?.gain.setTargetAtTime(0, ac.currentTime, 0.05); return }
    if (!rumble && noiseBuf) {
      const src = ac.createBufferSource(), f = ac.createBiquadFilter()
      rumble = ac.createGain()
      rumble.gain.value = 0
      src.buffer = noiseBuf
      src.loop = true
      f.type = 'lowpass'
      f.frequency.value = 220
      src.connect(f).connect(rumble).connect(master)
      src.start()
    }
    rumble?.gain.setTargetAtTime(on ? 0.5 : 0, ac.currentTime, 0.06)
  }
  const sfx = {
    start: () => { tone('square', 330, 660, 0.12, 0.2); tone('square', 660, 990, 0.12, 0.18, 0.1) },
    fire: () => tone('square', 900, 180, 0.11, 0.16),
    text: () => tone('triangle', 420 + Math.random() * 180, 200, 0.07, 0.22),
    rock: (size: 1 | 2 | 3) => {
      const dur = [0.15, 0.28, 0.45][size - 1]
      noise(dur, 0.8, [1800, 1500, 1200][size - 1], 160)
      tone('sawtooth', [220, 150, 95][size - 1], 35, dur, 0.4)
    },
    ship: () => { noise(0.8, 0.9, 2600, 90); tone('sawtooth', 240, 30, 0.7, 0.35) },
    wave: () => { tone('square', 200, 200, 0.09, 0.15); tone('square', 260, 260, 0.09, 0.15, 0.12) },
    over: () => [330, 262, 196, 147].forEach((f, i) => tone('triangle', f, f * 0.97, 0.32, 0.3, i * 0.28)),
    cleared: () => [392, 494, 587, 784].forEach((f, i) => tone('square', f, f, 0.18, 0.2, i * 0.12)),
  }
  const setSound = (on: boolean) => {
    soundOn = on
    try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off') } catch {}
    soundBtn.textContent = soundLabel(on)
    soundBtn.setAttribute('aria-pressed', String(on))
    status.textContent = on ? 'Sound on' : 'Sound off'
    if (on) { awake(); setTimeout(sfx.text, 60) } else thrustSound(false)
  }
  soundBtn.textContent = soundLabel(soundOn)
  soundBtn.setAttribute('aria-pressed', String(soundOn))
  awake()
  setTimeout(sfx.start, 90)
  document.addEventListener('visibilitychange', () => {
    if (!ac) return
    if (document.hidden) void ac.suspend().catch(() => {})
    else awake()
  })

  let W = 0, H = 0, floor = 0
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    W = innerWidth; H = innerHeight
    floor = bar.getBoundingClientRect().top
    canvas.width = W * dpr; canvas.height = H * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  resize()
  addEventListener('resize', resize)

  // ---- game state ----
  const keys = new Set<string>()
  // `scale` applies to the hero's 120-unit drawing, so 0.42 makes a ship about 36px long.
  const SCALE = 0.42
  const ship = { x: W / 2, y: H / 2, vx: 0, vy: 0, a: -Math.PI / 2, invuln: 1.5, cool: 0, scale: SCALE }

  // If the hero's ship is on screen, that is the one you fly: start exactly over it and glide to the centre.
  let entry: { x: number; y: number; a: number; scale: number; t: number } | null = null
  const heroShip = document.getElementById('hero-ship')
  if (heroShip) {
    const r = heroShip.getBoundingClientRect()
    if (!reduce && r.bottom > 0 && r.top < H) {
      const css = getComputedStyle(heroShip)
      const m = new DOMMatrix(css.transform)
      entry = { x: r.left + r.width / 2, y: r.top + r.height / 2, a: Math.atan2(m.b, m.a) - Math.PI / 2, scale: parseFloat(css.width) / 120, t: 0 }
      Object.assign(ship, { x: entry.x, y: entry.y, a: entry.a, scale: entry.scale })
    }
    document.getElementById('hero-launch')!.style.visibility = 'hidden'
  }
  let rocks: Rock[] = [], bullets: Bullet[] = [], bits: Bit[] = []
  let score = 0, lives = 3, wave = 0, mode: 'play' | 'over' | 'cleared' = 'play', tPlay = 0

  const makeRock = (x: number, y: number, size: 1 | 2 | 3): Rock => {
    const r = RADIUS[size], sp = (80 - size * 18) * (0.6 + Math.random() * 0.8), dir = Math.random() * TAU
    return { x, y, vx: Math.cos(dir) * sp, vy: Math.sin(dir) * sp, size, r, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 1.2, shape: Array.from({ length: 10 }, () => 0.72 + Math.random() * 0.45) }
  }
  const spawnWave = () => {
    wave++
    for (let i = 0; i < 2 + wave; i++) {
      let x = 0, y = 0
      do { x = Math.random() * W; y = Math.random() * floor } while (Math.hypot(x - ship.x, y - ship.y) < 220)
      rocks.push(makeRock(x, y, 3))
    }
  }
  if (!entry) spawnWave() // otherwise the first rocks arrive once the ship is in place

  const burst = (x: number, y: number, color: string, n = 8) => {
    for (let i = 0; i < (reduce ? 3 : n); i++) {
      const a = Math.random() * TAU, s = 40 + Math.random() * 160
      bits.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 + Math.random() * 0.3, color })
    }
  }

  const maxScroll = () => Math.max(0, document.documentElement.scrollHeight - innerHeight)
  const shift = (dy: number) => {
    ship.y -= dy
    rocks.forEach((r) => (r.y -= dy))
    bullets.forEach((b) => { b.y -= dy; b.py -= dy })
    bits.forEach((b) => (b.y -= dy))
  }
  const scrollBy = (d: number) => {
    const before = scrollY
    scrollTo({ top: before + d, behavior: 'instant' })
    shift(scrollY - before)
  }

  const hitText = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null
    const t = el?.closest?.('.sh-w, .ci') as HTMLElement | null
    if (!t || t.classList.contains('sh-dead')) return false
    t.classList.add('sh-dead')
    destroyed++
    score += 10
    burst(x, y, col('--brand'), 6)
    sfx.text()
    return true
  }

  const killShip = () => {
    lives--
    burst(ship.x, ship.y, col('--hot'), 24)
    sfx.ship()
    if (lives <= 0) return finish('over')
    Object.assign(ship, { x: W / 2, y: H / 2, vx: 0, vy: 0, a: -Math.PI / 2, invuln: 2.2 })
  }

  // ---- leaderboard: a score above 50 can be posted under a name. It needs the scores API; without it (offline, or
  // too many games this hour) the end screen says so. ----
  const SCORES_API = '/api/scores'
  const NAME_KEY = 'jj-asteroids-name'
  const MIN_POST = 51
  type Entry = { name: string; score: number }
  const FONT = '"JetBrains Mono Variable", ui-monospace, monospace'
  let runId: string | null = null
  let board: Entry[] | null = null
  let posted: { name: string; score: number; rank: number } | null = null
  let dismissed = false

  const loadBoard = async () => {
    try {
      const r = await fetch(SCORES_API)
      if (r.ok) board = ((await r.json()) as { scores: Entry[] }).scores
    } catch {}
  }
  // Every game gets an id from the server; a score can only be posted against one, once.
  void (async () => {
    try {
      const r = await fetch(`${SCORES_API}/start`, { method: 'POST' })
      if (r.ok) runId = ((await r.json()) as { runId: string }).runId
    } catch {}
  })()
  void loadBoard()

  const postScore = async (name: string) => {
    const r = await fetch(SCORES_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ runId, name, score }),
    })
    const data = (await r.json().catch(() => ({}))) as { error?: string; rank?: number; name?: string; scores?: Entry[] }
    if (!r.ok) throw new Error(data.error || 'Could not save your score. Try again.')
    posted = { name: data.name ?? name, score, rank: data.rank ?? 0 }
    if (data.scores) board = data.scores
    try { localStorage.setItem(NAME_KEY, posted.name) } catch {}
    status.textContent = `Saved. You are number ${posted.rank} on the leaderboard.`
  }

  const panel = document.createElement('div')
  panel.style.cssText = `position:absolute;left:50%;top:calc(50% + 112px);transform:translateX(-50%);width:min(92vw,360px);overflow:auto;pointer-events:auto;display:none;box-sizing:border-box;padding:12px 14px;border-radius:14px;border:1px solid ${col('--line')};background:${col('--bg')};color:${col('--fg')};font:500 13px ${FONT};line-height:1.45`
  root.append(panel)

  const renderPanel = () => {
    panel.replaceChildren()
    panel.style.maxHeight = `${bar.getBoundingClientRect().top - H / 2 - 124}px`
    const add = (tag: string, css: string, text?: string, parent: HTMLElement = panel) => {
      const el = document.createElement(tag)
      el.style.cssText = css
      if (text) el.textContent = text
      parent.append(el)
      return el
    }
    const muted = col('--muted')
    if (mode === 'play') { panel.style.display = 'none'; return }

    if (score >= MIN_POST && runId && !posted && !dismissed) {
      add('div', 'font-weight:700;margin-bottom:8px', `You scored ${score}. Add your name to the leaderboard?`)
      const form = add('form', 'display:flex;gap:6px') as HTMLFormElement
      const input = add('input', `flex:1;min-width:0;padding:7px 10px;border-radius:8px;border:1px solid ${col('--line')};background:${col('--bg-soft')};color:${col('--fg')};font:inherit`, '', form) as HTMLInputElement
      input.type = 'text'
      input.maxLength = 16
      input.placeholder = 'Your name'
      input.autocomplete = 'off'
      input.setAttribute('aria-label', 'Your name for the leaderboard')
      try { input.value = localStorage.getItem(NAME_KEY) ?? '' } catch {}
      const btn = (label: string, primary: boolean) => {
        const b = add('button', `padding:7px 12px;border-radius:8px;cursor:pointer;font:inherit;font-weight:700;border:1px solid ${primary ? col('--brand') : col('--line')};background:${primary ? col('--brand') : 'transparent'};color:${primary ? col('--brand-ink') : col('--fg')}`, label, form) as HTMLButtonElement
        b.type = primary ? 'submit' : 'button'
        return b
      }
      const postBtn = btn('Post', true)
      const skipBtn = btn('Skip', false)
      const msg = add('div', `margin-top:6px;min-height:1.2em;color:${col('--hot')}`)
      add('div', `margin-top:2px;font-size:11px;color:${muted}`, 'Public. Only your name and score are shown.')
      msg.setAttribute('role', 'alert')
      form.addEventListener('submit', async (e) => {
        e.preventDefault()
        const name = input.value.trim()
        if (name.length < 2) { msg.textContent = 'Use at least 2 characters.'; return }
        postBtn.disabled = true
        msg.textContent = ''
        try { await postScore(name) } catch (err) { msg.textContent = (err as Error).message; postBtn.disabled = false; return }
        renderPanel()
      })
      skipBtn.addEventListener('click', () => { dismissed = true; renderPanel() })
      panel.style.display = 'block'
      if (!touch) setTimeout(() => input.focus(), 60)
      return
    }

    if (!runId && !posted) {
      add('div', `color:${muted}${board ? ';margin-bottom:8px' : ''}`, "This score can't be saved: high scores aren't available right now.")
    }
    if (!board) { panel.style.display = 'block'; return }
    add('div', 'font-weight:700;margin-bottom:4px', posted ? `You are number ${posted.rank}. Top players` : 'Top players')
    if (!board.length) add('div', `color:${muted}`, `No scores yet. Be the first with ${MIN_POST} or more.`)
    board.slice(0, 5).forEach((e, i) => {
      const mine = !!posted && e.name === posted.name && e.score === posted.score
      const row = add('div', `display:flex;justify-content:space-between;gap:12px;${mine ? `color:${col('--brand')};font-weight:700` : ''}`)
      add('span', 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap', `${i + 1}. ${e.name}`, row)
      add('span', '', String(e.score), row)
    })
    if (!posted && score < MIN_POST) add('div', `margin-top:4px;color:${muted}`, `Score ${MIN_POST} or more to join.`)
    const link = add('a', `display:inline-block;margin-top:6px;color:${col('--brand')}`, 'Full leaderboard →') as HTMLAnchorElement
    link.href = '/leaderboard'
    panel.style.display = 'block'
  }

  const finish = (m: 'over' | 'cleared') => {
    mode = m
    thrustSound(false)
    if (m === 'over') sfx.over(); else sfx.cleared()
    if (score > best) { best = score; try { localStorage.setItem(BEST_KEY, String(best)) } catch {} }
    status.textContent = `${m === 'over' ? 'Game over' : 'Page cleared'}. Score ${score}. Best ${best}.`
    renderPanel()
    void loadBoard().then(() => { if (mode !== 'play' && !panel.querySelector('form')) renderPanel() })
  }

  const update = (dt: number) => {
    if (entry) {
      entry.t = Math.min(1, entry.t + dt / 0.9)
      const k = entry.t < 0.5 ? 4 * entry.t ** 3 : 1 - (-2 * entry.t + 2) ** 3 / 2
      const turnBy = ((-Math.PI / 2 - entry.a + 3 * Math.PI) % TAU) - Math.PI
      ship.x = entry.x + (W / 2 - entry.x) * k
      ship.y = entry.y + (H / 2 - entry.y) * k
      ship.a = entry.a + turnBy * k
      ship.scale = entry.scale + (SCALE - entry.scale) * k
      if (entry.t === 1) entry = null
      return
    }
    tPlay += dt
    const turn = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0)
    ship.a += turn * 4.4 * dt
    if (keys.has('up')) { ship.vx += Math.cos(ship.a) * 440 * dt; ship.vy += Math.sin(ship.a) * 440 * dt }
    const damp = Math.pow(0.45, dt)
    ship.vx *= damp; ship.vy *= damp
    const sp = Math.hypot(ship.vx, ship.vy)
    if (sp > 520) { ship.vx *= 520 / sp; ship.vy *= 520 / sp }
    ship.x += ship.vx * dt; ship.y += ship.vy * dt
    ship.invuln = Math.max(0, ship.invuln - dt)

    // sides wrap. Top and bottom scroll the page, so the whole page can be cleared.
    if (ship.x < -12) ship.x = W + 12
    if (ship.x > W + 12) ship.x = -12
    if (ship.y > floor + 12) {
      const room = maxScroll() - scrollY
      if (room > 2) scrollBy(Math.min(room, H * 0.85)); else ship.y = -12
    } else if (ship.y < -12) {
      if (scrollY > 2) scrollBy(-Math.min(scrollY, H * 0.85)); else ship.y = floor + 12
    }

    // firing (hold space)
    ship.cool -= dt
    if (keys.has('fire') && ship.cool <= 0) {
      ship.cool = 0.17
      const vx = Math.cos(ship.a) * 640 + ship.vx * 0.5, vy = Math.sin(ship.a) * 640 + ship.vy * 0.5
      const nx = ship.x + Math.cos(ship.a) * 21, ny = ship.y + Math.sin(ship.a) * 21
      bullets.push({ x: nx, y: ny, px: nx, py: ny, vx, vy, life: 1.1 })
      sfx.fire()
    }

    // bullets: shoot text and rocks
    for (const b of bullets) {
      b.px = b.x; b.py = b.y
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt
      if (b.x < 0 || b.x > W) b.life = 0
      if (b.life <= 0) continue
      if (hitText(b.x, b.y) || hitText((b.x + b.px) / 2, (b.y + b.py) / 2)) { b.life = 0; continue }
      for (const r of rocks) {
        if (Math.hypot(b.x - r.x, b.y - r.y) < r.r) {
          b.life = 0
          score += POINTS[r.size]
          burst(r.x, r.y, col('--fg'), 10)
          sfx.rock(r.size)
          r.r = -1
          if (r.size > 1) { rocks.push(makeRock(r.x, r.y, (r.size - 1) as 1 | 2), makeRock(r.x, r.y, (r.size - 1) as 1 | 2)) }
          break
        }
      }
    }
    bullets = bullets.filter((b) => b.life > 0)
    rocks = rocks.filter((r) => r.r > 0)

    for (const r of rocks) {
      r.x += r.vx * dt; r.y += r.vy * dt; r.rot += r.vr * dt
      if (r.x < -r.r) r.x = W + r.r
      if (r.x > W + r.r) r.x = -r.r
      if (r.y < -r.r) r.y = floor + r.r
      if (r.y > floor + r.r) r.y = -r.r
      if (!ship.invuln && Math.hypot(r.x - ship.x, r.y - ship.y) < r.r + 11) { killShip(); break }
    }
    if (!rocks.length && mode === 'play') { spawnWave(); sfx.wave() }
    if (mode === 'play' && destroyed >= total * 0.97) finish('cleared')
  }

  const poly = (r: Rock) => {
    ctx.beginPath()
    r.shape.forEach((m, i) => {
      const a = r.rot + (i / r.shape.length) * TAU
      const x = r.x + Math.cos(a) * r.r * m, y = r.y + Math.sin(a) * r.r * m
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
    })
    ctx.closePath()
  }

  const mono = (px: number, w = 600) => `${w} ${px}px "JetBrains Mono Variable", ui-monospace, monospace`
  const centered = (text: string, y: number, font: string, color: string) => {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(text, W / 2, y)
  }

  const shape = (fill: string, ...pts: number[]) => {
    ctx.beginPath()
    for (let i = 0; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1])
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill()
  }
  const setText = (el: HTMLElement, text: string) => { if (el.textContent !== text) el.textContent = text }

  const draw = () => {
    ctx.clearRect(0, 0, W, H)
    const brand = col('--brand'), hot = col('--hot'), fg = col('--fg'), muted = col('--muted'), bg = col('--bg')
    const brandDark = `color-mix(in srgb, ${brand} 62%, black)`
    ctx.lineWidth = 2; ctx.lineJoin = 'round'

    ctx.strokeStyle = fg
    for (const r of rocks) { poly(r); ctx.fillStyle = bg; ctx.globalAlpha = 0.55; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke() }

    ctx.fillStyle = brand
    for (const b of bullets) { ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, TAU); ctx.fill() }
    for (const b of bits) { ctx.globalAlpha = Math.max(0, b.life * 2); ctx.fillStyle = b.color; ctx.fillRect(b.x - 1.5, b.y - 1.5, 3, 3) }
    ctx.globalAlpha = 1

    if (lives > 0 && (entry || !(ship.invuln > 0 && Math.floor(tPlay * 10) % 2))) {
      ctx.save(); ctx.translate(ship.x, ship.y); ctx.rotate(ship.a + Math.PI / 2); ctx.scale(ship.scale, ship.scale)
      if (entry || (keys.has('up') && mode === 'play')) shape(hot, -11, 36, 0, 58 + Math.random() * 16, 11, 36)
      shape(brandDark, 0, -48, 34, 38, 0, 22)
      shape(brand, 0, -48, -34, 38, 0, 22)
      shape(bg, 0, -20, 8, 6, 0, 12, -8, 6)
      ctx.restore()
    }

    setText(hudScore, String(score))
    setText(hudLives, '▲'.repeat(Math.max(0, lives)) || '–')
    setText(hudPage, `${Math.min(100, Math.round((destroyed / total) * 100))}%`)
    if (hudBest) setText(hudBest, String(best))

    if (mode !== 'play') {
      ctx.globalAlpha = 0.95; ctx.fillStyle = bg; ctx.fillRect(0, H / 2 - 90, W, 190); ctx.globalAlpha = 1
      centered(mode === 'over' ? 'Game over' : 'Page cleared!', H / 2 - 30, `400 40px ${col('--font-righteous') || 'sans-serif'}`, mode === 'over' ? hot : brand)
      centered(`Score ${score}   Best ${best}`, H / 2 + 8, mono(16), fg)
      centered(touch ? 'Tap • to play again' : 'Space: play again     Esc: exit', H / 2 + 44, mono(14), muted)
    }
  }

  // ---- loop ----
  let last = performance.now()
  const frame = (t: number) => {
    const dt = Math.min(0.05, (t - last) / 1000)
    last = t
    if (mode === 'play') update(dt)
    thrustSound(mode === 'play' && keys.has('up'))
    for (const b of bits) { b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt }
    bits = bits.filter((b) => b.life > 0)
    draw()
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)

  // ---- input ----
  const MAP: Record<string, string> = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', Space: 'fire' }
  // Reloading puts every destroyed word back. Quitting mid-game with any score ends the game first, so the name
  // form or the board shows; the next Exit really leaves.
  const exit = () => {
    if (mode === 'play' && score > 0) return finish('over')
    location.reload()
  }
  const restart = () => { try { sessionStorage.setItem('jj-shoot', '1') } catch {} ; location.reload() }
  const typing = (e: Event) => (e.target as HTMLElement | null)?.matches?.('input,textarea,select')
  const down = (e: KeyboardEvent) => {
    if (typing(e)) return
    awake()
    if (e.code === 'Escape') { e.preventDefault(); return exit() }
    if (e.code === 'KeyM') { e.preventDefault(); return setSound(!soundOn) }
    const k = MAP[e.code]
    if (!k) return
    e.preventDefault()
    if (mode !== 'play') { if (e.code === 'Space' && !e.repeat) restart(); return }
    keys.add(k)
  }
  const up = (e: KeyboardEvent) => {
    const k = MAP[e.code]
    if (!k || typing(e)) return
    e.preventDefault() // stops Space from "clicking" a focused button
    keys.delete(k)
  }
  addEventListener('keydown', down, true)
  addEventListener('keyup', up, true)
  exitBtn.addEventListener('click', exit)
  soundBtn.addEventListener('click', () => setSound(!soundOn))
  addEventListener('pointerdown', awake, true)
  addEventListener('blur', () => keys.clear())

  if (touch) {
    const pad = document.createElement('div')
    pad.style.cssText = 'position:absolute;left:0;right:0;bottom:14px;display:flex;justify-content:space-between;padding:0 14px;pointer-events:none'
    const mk = (label: string, key: string, wide = false) => {
      const b = document.createElement('button')
      b.type = 'button'; b.textContent = label; b.setAttribute('aria-label', key)
      b.style.cssText = `pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none;width:${wide ? 92 : 64}px;height:64px;border-radius:32px;border:1px solid ${col('--line')};background:${col('--bg')};color:${col('--brand')};font:600 22px ui-monospace,monospace;opacity:.92`
      const on = (e: Event) => { e.preventDefault(); if (mode === 'play') keys.add(key); else if (key === 'fire') restart() }
      const off = (e: Event) => { e.preventDefault(); keys.delete(key) }
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off)
      return b
    }
    const left = document.createElement('div'), right = document.createElement('div')
    left.style.cssText = right.style.cssText = 'display:flex;gap:10px'
    left.append(mk('◀', 'left'), mk('▶', 'right'))
    right.append(mk('▲', 'up'), mk('•', 'fire', true))
    pad.append(left, right)
    root.append(pad)
  }
}
