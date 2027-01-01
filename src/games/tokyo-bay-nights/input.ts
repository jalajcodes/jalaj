export interface Frame {
  x: number
  y: number
  sprint: boolean
  jump: boolean
  fire: boolean
  aim: boolean
  brake: boolean
  dx: number
  dy: number
}

const DRIVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'])
const MOVE = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'])

export class Input {
  private keys = new Set<string>()
  private taps = new Set<string>()
  private dx = 0
  private dy = 0
  private mouse = [false, false]
  private stick = { x: 0, y: 0 }
  private driving = false
  private held = new Set<string>()
  private padWas: boolean[] = []
  private wheelAt = -1000
  private notched = false
  private retry?: ReturnType<typeof setTimeout>
  sensitivity = 1
  enabled = false
  touch = false
  /** Ignores the mouse until the pointer is captured, so on-screen sliders stay usable. */
  needLock = false

  constructor(private canvas: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (this.enabled && MOVE.has(e.code)) e.preventDefault()
      if (e.repeat) return
      if (this.enabled && !this.needLock && DRIVE.has(e.code)) this.lock()
      this.keys.add(e.code)
      this.taps.add(e.code)
    })
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    addEventListener('blur', () => this.reset())
    addEventListener('mousemove', (e) => {
      if (!this.enabled || this.touch || (this.needLock && !document.pointerLockElement)) return
      this.dx += e.movementX
      this.dy += e.movementY
    })
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled || this.touch) return
      this.lock()
      if (e.button === 0) this.mouse[0] = true
      if (e.button === 2) this.mouse[1] = true
    })
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse[0] = false
      if (e.button === 2) this.mouse[1] = false
    })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    addEventListener('wheel', (e) => this.wheel(e), { passive: false })
  }

  /** A mouse wheel changes weapon. Two fingers on a trackpad send the same event, and those turn the camera. */
  private wheel(e: WheelEvent) {
    if (!this.enabled || (this.needLock && !document.pointerLockElement)) return
    // Also keeps a sideways swipe from going back a page.
    e.preventDefault()
    if (e.ctrlKey) return
    // A wheel turns in whole notches of 120. A swipe can pass through that number, so only its first event is judged.
    if (e.timeStamp - this.wheelAt > 250) {
      const notch = Math.abs((e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0)
      this.notched = !e.deltaX && (e.deltaMode !== 0 || (notch > 0 && notch % 120 === 0))
    }
    this.wheelAt = e.timeStamp
    if (this.notched) this.taps.add(e.deltaY > 0 ? 'WheelDown' : 'WheelUp')
    else {
      this.dx -= e.deltaX
      this.dy -= e.deltaY
    }
  }

  /** Browsers refuse the mouse for about a second after Esc has let go of it, so a refusal is worth a second try. */
  lock(again = true) {
    if (this.touch || document.pointerLockElement) return
    clearTimeout(this.retry)
    const refused = () => {
      if (again) this.retry = setTimeout(() => this.enabled && !this.needLock && this.lock(false), 1400)
    }
    try {
      void (this.canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(refused)
    } catch {
      refused()
    }
  }

  reset() {
    this.keys.clear()
    this.taps.clear()
    this.held.clear()
    this.mouse = [false, false]
    this.stick = { x: 0, y: 0 }
    this.dx = this.dy = 0
  }

  /** Swaps the phone buttons for pedals. Lets go of everything, as the button under a finger may have gone. */
  drive(on: boolean) {
    if (on === this.driving) return
    this.driving = on
    this.held.clear()
    document.body.classList.toggle('driving', on)
  }

  tap(code: string) {
    this.taps.add(code)
  }
  tapped(...codes: string[]) {
    return codes.some((c) => this.taps.has(c))
  }
  endFrame() {
    this.taps.clear()
  }

  bindTouch(root: HTMLElement) {
    const pad = root.querySelector<HTMLElement>('[data-stick]')!
    const knob = pad.querySelector('i')!
    const move = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect()
      const travel = r.width * 0.36
      let x = (e.clientX - r.left - r.width / 2) / travel
      let y = (e.clientY - r.top - r.height / 2) / travel
      const l = Math.max(1, Math.hypot(x, y))
      x /= l
      y /= l
      this.stick = { x, y: -y }
      knob.style.transform = `translate(${x * travel}px, ${y * travel}px)`
    }
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      pad.setPointerCapture(e.pointerId)
      move(e)
    })
    pad.addEventListener('pointermove', (e) => pad.hasPointerCapture(e.pointerId) && move(e))
    const end = () => {
      this.stick = { x: 0, y: 0 }
      knob.style.transform = ''
    }
    pad.addEventListener('pointerup', end)
    pad.addEventListener('pointercancel', end)
    root.querySelectorAll<HTMLElement>('[data-key]').forEach((b) => {
      const k = b.dataset.key!
      let last = { x: 0, y: 0 }
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault()
        b.setPointerCapture(e.pointerId)
        this.held.add(k)
        this.taps.add(k)
        last = { x: e.clientX, y: e.clientY }
      })
      // Sliding the thumb that fires also aims, since that thumb cannot drag the view.
      if (k === 'Fire')
        b.addEventListener('pointermove', (e) => {
          if (!b.hasPointerCapture(e.pointerId)) return
          this.dx += (e.clientX - last.x) * 2.4
          this.dy += (e.clientY - last.y) * 2.4
          last = { x: e.clientX, y: e.clientY }
        })
      const up = () => this.held.delete(k)
      b.addEventListener('pointerup', up)
      b.addEventListener('pointercancel', up)
    })
    type Finger = { id: number; x: number; y: number }
    let look: Finger | null = null
    let push: Finger | null = null
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return
      if (look && this.needLock) push = { id: e.pointerId, x: e.clientX, y: e.clientY }
      else look = { id: e.pointerId, x: e.clientX, y: e.clientY }
    })
    addEventListener('pointermove', (e) => {
      if (push?.id === e.pointerId) {
        const unit = (v: number) => Math.max(-1, Math.min(1, v / 70))
        this.stick = { x: unit(e.clientX - push.x), y: unit(push.y - e.clientY) }
        return
      }
      if (!look || e.pointerId !== look.id) return
      this.dx += (e.clientX - look.x) * 2.4
      this.dy += (e.clientY - look.y) * 2.4
      look.x = e.clientX
      look.y = e.clientY
    })
    const stop = (e: PointerEvent) => {
      if (look?.id === e.pointerId) look = null
      if (push?.id === e.pointerId) {
        push = null
        this.stick = { x: 0, y: 0 }
      }
    }
    addEventListener('pointerup', stop)
    addEventListener('pointercancel', stop)
  }

  read(dt: number): Frame {
    const k = (...c: string[]) => c.some((n) => this.keys.has(n) || this.held.has(n))
    // Small movements steer gently, so a thumb can hold a lane. Speed is left to the pedals.
    const sx = this.driving ? Math.sign(this.stick.x) * Math.abs(this.stick.x) ** 1.5 : this.stick.x
    const sy = this.driving ? 0 : this.stick.y
    let x = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0) + sx
    let y = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0) + sy
    let dx = this.dx * 0.0022 * this.sensitivity
    let dy = this.dy * 0.0022 * this.sensitivity
    this.dx = this.dy = 0
    const f = {
      sprint: k('ShiftLeft', 'ShiftRight') || Math.hypot(this.stick.x, this.stick.y) > 0.92,
      jump: k('Space'),
      brake: k('Space'),
      fire: this.mouse[0] || k('Fire'),
      aim: this.mouse[1] || k('Aim', 'KeyQ'),
    }
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard')
    if (pad) {
      const dz = (v: number) => (Math.abs(v) < 0.16 ? 0 : v)
      const b = pad.buttons.map((q) => q.pressed)
      x += dz(pad.axes[0])
      y += b[7] || b[6] ? pad.buttons[7].value - pad.buttons[6].value : -dz(pad.axes[1])
      dx += dz(pad.axes[2]) * dt * 3
      dy += dz(pad.axes[3]) * dt * 2
      f.jump ||= b[0]
      f.brake ||= b[5]
      f.sprint ||= b[1]
      f.aim ||= b[6]
      f.fire ||= b[7]
      const map: Record<number, string> = {
        3: 'KeyF',
        2: 'KeyE',
        14: 'WheelUp',
        15: 'WheelDown',
        12: 'KeyR',
        9: 'KeyP',
        8: 'KeyM',
        11: 'KeyH',
      }
      for (const [i, c] of Object.entries(map)) if (b[+i] && !this.padWas[+i]) this.taps.add(c)
      this.padWas = b
    }
    return { ...f, x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)), dx, dy }
  }
}
