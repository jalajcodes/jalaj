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

const MOVE = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'])

export class Input {
  private keys = new Set<string>()
  private taps = new Set<string>()
  private dx = 0
  private dy = 0
  private mouse = [false, false]
  private stick = { x: 0, y: 0 }
  private held = new Set<string>()
  private padWas: boolean[] = []
  sensitivity = 1
  enabled = false
  touch = false
  /** Ignores the mouse until the pointer is captured, so on-screen sliders stay usable. */
  needLock = false

  constructor(private canvas: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (this.enabled && MOVE.has(e.code)) e.preventDefault()
      if (e.repeat) return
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
      if (!this.enabled) return
      this.lock()
      if (e.button === 0) this.mouse[0] = true
      if (e.button === 2) this.mouse[1] = true
    })
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse[0] = false
      if (e.button === 2) this.mouse[1] = false
    })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    addEventListener('wheel', (e) => this.enabled && this.taps.add(e.deltaY > 0 ? 'WheelDown' : 'WheelUp'), {
      passive: true,
    })
  }

  lock() {
    if (this.touch || document.pointerLockElement) return
    try {
      void (this.canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {})
    } catch {}
  }

  reset() {
    this.keys.clear()
    this.taps.clear()
    this.held.clear()
    this.mouse = [false, false]
    this.stick = { x: 0, y: 0 }
    this.dx = this.dy = 0
  }

  tapped(...codes: string[]) {
    return codes.some((c) => this.taps.has(c))
  }
  endFrame() {
    this.taps.clear()
  }

  bindTouch(root: HTMLElement) {
    const nub = root.querySelector<HTMLElement>('[data-stick]')!
    const knob = nub.firstElementChild as HTMLElement
    const move = (e: PointerEvent) => {
      const r = nub.getBoundingClientRect()
      let x = (e.clientX - r.left - r.width / 2) / (r.width / 2)
      let y = (e.clientY - r.top - r.height / 2) / (r.height / 2)
      const l = Math.max(1, Math.hypot(x, y))
      x /= l
      y /= l
      this.stick = { x, y: -y }
      knob.style.transform = `translate(${x * 34}px, ${y * 34}px)`
    }
    nub.addEventListener('pointerdown', (e) => {
      nub.setPointerCapture(e.pointerId)
      move(e)
    })
    nub.addEventListener('pointermove', (e) => nub.hasPointerCapture(e.pointerId) && move(e))
    const end = () => {
      this.stick = { x: 0, y: 0 }
      knob.style.transform = ''
    }
    nub.addEventListener('pointerup', end)
    nub.addEventListener('pointercancel', end)
    root.querySelectorAll<HTMLElement>('[data-key]').forEach((b) => {
      const k = b.dataset.key!
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault()
        b.setPointerCapture(e.pointerId)
        this.held.add(k)
        this.taps.add(k)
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
        end()
      }
    }
    addEventListener('pointerup', stop)
    addEventListener('pointercancel', stop)
  }

  read(dt: number): Frame {
    const k = (...c: string[]) => c.some((n) => this.keys.has(n) || this.held.has(n))
    let x = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0) + this.stick.x
    let y = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0) + this.stick.y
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
