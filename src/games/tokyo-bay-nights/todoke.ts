// The machine in the arcade: carry parcels up a busy street seen from above.

const W = 180
const H = 240
const LANES = 5
const LANE = 30
const LEFT = 15
const ME = 200
const FONT = 'px ui-monospace, Menlo, Consolas, monospace'

interface Thing {
  lane: number
  y: number
  kind: 'car' | 'parcel' | 'door'
  color: string
  /** How fast it drives, in pixels a second. */
  pace: number
}

const laneX = (lane: number) => LEFT + LANE * (lane + 0.5)

export class Todoke {
  best = 0
  score = 0
  over = true
  onOver: (score: number, record: boolean) => void = () => {}
  sound: (note: number, seconds: number) => void = () => {}
  private g: CanvasRenderingContext2D
  private lane = 2
  private x = laneX(2)
  private lives = 3
  private load = 0
  private far = 0
  private next = 0
  private safe = 0
  private things: Thing[] = []

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = W * 2
    canvas.height = H * 2
    this.g = canvas.getContext('2d')!
    this.g.scale(2, 2)
  }

  start() {
    this.score = this.load = this.far = 0
    this.lives = 3
    this.lane = 2
    this.x = laneX(2)
    this.next = 60
    this.safe = 1
    this.things = []
    this.over = false
  }

  move(d: number) {
    if (this.over) return
    const to = Math.min(LANES - 1, Math.max(0, this.lane + d))
    if (to !== this.lane) this.sound(76, 0.04)
    this.lane = to
  }

  private row() {
    const speed = this.speed
    const free = Math.floor(Math.random() * LANES)
    const busy = Math.min(3, 1 + Math.floor(this.far / 1800 + Math.random() * 1.4))
    const lanes = [0, 1, 2, 3, 4].filter((l) => l !== free).sort(() => Math.random() - 0.5)
    for (const lane of lanes.slice(0, busy))
      this.things.push({
        lane,
        y: -30,
        kind: 'car',
        color: ['#d9502e', '#e9ebe8', '#3b78c4', '#f0b429', '#5d8f5a'][Math.floor(Math.random() * 5)],
        pace: speed * 0.35,
      })
    const roll = Math.random()
    if (roll < 0.5) this.things.push({ lane: free, y: -24, kind: 'parcel', color: '#c8935a', pace: 0 })
    else if (roll < 0.72 && this.load) this.things.push({ lane: free, y: -24, kind: 'door', color: '#5fe3d0', pace: 0 })
  }

  private get speed() {
    return Math.min(210, 85 + this.far / 75)
  }

  update(dt: number) {
    if (this.over) return
    const v = this.speed
    this.far += v * dt
    this.safe -= dt
    this.x += (laneX(this.lane) - this.x) * (1 - Math.exp(-18 * dt))
    if ((this.next -= v * dt) <= 0) {
      this.row()
      // Cars close in more slowly than the road goes by, so rows need room for a change of lane between them.
      this.next = 165 + Math.random() * 45
    }
    for (const t of this.things) t.y += (v - t.pace) * dt
    this.things = this.things.filter((t) => {
      if (t.y > H + 30) return false
      const reach = t.kind === 'car' ? 27 : 20
      if (Math.abs(t.y - ME) > reach || Math.abs(laneX(t.lane) - this.x) > 17) return true
      if (t.kind === 'parcel') {
        this.load = Math.min(5, this.load + 1)
        this.score += 10
        this.sound(81, 0.07)
        return false
      }
      if (t.kind === 'door') {
        this.score += this.load * this.load * 20
        this.load = 0
        this.sound(88, 0.16)
        return false
      }
      if (this.safe > 0) return true
      this.safe = 1.4
      this.load = 0
      this.sound(40, 0.3)
      if (--this.lives <= 0) this.end()
      return false
    })
  }

  private end() {
    this.over = true
    const record = this.score > this.best
    if (record) this.best = this.score
    this.onOver(this.score, record)
  }

  draw() {
    const g = this.g
    const box = (c: string, x: number, y: number, w: number, h: number) => {
      g.fillStyle = c
      g.fillRect(Math.round(x), Math.round(y), w, h)
    }
    box('#22314a', 0, 0, W, H)
    box('#30343c', LEFT, 0, LANE * LANES, H)
    for (let i = 1; i < LANES; i++)
      for (let y = (this.far % 24) - 24; y < H; y += 24) box('#7d858f', LEFT + LANE * i - 1, y, 2, 11)
    for (let y = (this.far % 60) - 60; y < H; y += 60) {
      box('#ffcf6b', 3, y, 7, 16)
      box('#ff7d6b', W - 10, y + 30, 7, 16)
    }
    for (const t of this.things) {
      const x = laneX(t.lane)
      if (t.kind === 'car') {
        box(t.color, x - 9, t.y - 17, 18, 34)
        box('#10161c', x - 7, t.y - 8, 14, 7)
        box('#10161c', x - 7, t.y + 7, 14, 5)
        box('#ff5040', x - 8, t.y + 15, 4, 2)
        box('#ff5040', x + 4, t.y + 15, 4, 2)
      } else if (t.kind === 'parcel') {
        box(t.color, x - 7, t.y - 7, 14, 14)
        box('#f4e6c8', x - 1, t.y - 7, 3, 14)
      } else {
        box('#5fe3d0', x - 11, t.y - 11, 22, 22)
        box('#0f2a35', x - 8, t.y - 8, 16, 16)
        g.fillStyle = '#5fe3d0'
        g.font = `700 13${FONT}`
        g.textAlign = 'center'
        g.fillText('〒', x, t.y + 5)
      }
    }
    if (this.safe <= 0 || Math.floor(this.safe * 12) % 2 === 0) {
      box('#14181c', this.x - 2, ME - 14, 4, 28)
      box('#ffb23e', this.x - 5, ME - 7, 10, 13)
      box('#fff1dc', this.x - 3, ME - 9, 6, 6)
      for (let i = 0; i < this.load; i++) box('#c8935a', this.x - 5, ME + 5 - i * 4, 10, 3)
    }
    box('#0b1018d0', 0, 0, W, 20)
    g.font = `700 11${FONT}`
    g.fillStyle = '#fff'
    g.textAlign = 'left'
    g.fillText(String(this.score).padStart(5, '0'), 6, 14)
    g.textAlign = 'right'
    g.fillText(`BEST ${this.best}`, W - 6, 14)
    for (let i = 0; i < this.lives; i++) box('#ff6f59', W / 2 - 20 + i * 10, 6, 7, 7)
  }
}
