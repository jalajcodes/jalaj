import { LAYER, dist2, groundY } from './core'
import type { Game } from './game'
import { SPECS } from './vehicle'

const GRAVITY = 16
const MOON = 5

/** Codes typed into the pause menu. Switches stay on until the code is typed again or the page is reloaded. */
export class Cheats {
  safe = false
  turbo = false
  moon = false

  constructor(private game: Game) {}

  /** Something is on that would make a lap time or a record meaningless. */
  get unfair() {
    return this.safe || this.turbo || this.moon
  }
  /** Gravity compared with normal. */
  get pull() {
    return this.moon ? MOON / GRAVITY : 1
  }

  private codes: Record<string, () => string> = {
    OMAMORI: () => this.flip((this.safe = !this.safe), 'Nothing can hurt you or your car'),
    SHINKANSEN: () => this.flip((this.turbo = !this.turbo), 'Much faster cars'),
    TSUKI: () => {
      this.moon = !this.moon
      this.game.phys.world.gravity.y = -GRAVITY * this.pull
      // Sleeping cars would otherwise keep sitting as they did.
      for (const v of this.game.vehicles) v.body.wakeUp()
      return this.flip(this.moon, 'Moon gravity')
    },
    DARUMA: () => this.flip(this.game.bigHeads(), 'Big heads'),
    TAKARA: () => {
      this.game.earn(10000, 'Treasure')
      this.game.save()
      return '¥10,000 is yours.'
    },
    BUKI: () => {
      const p = this.game.player
      p.health = p.armor = 100
      p.ammo[1] = Math.max(p.ammo[1], 200)
      p.ammo[2] = Math.max(p.ammo[2], 600)
      return 'Full health, a vest and plenty of ammunition.'
    },
    TAIHO: () => {
      this.game.police.crime(0, 5)
      return 'Five stars. Run.'
    },
    NIGERO: () => {
      this.game.police.clear()
      return 'The police have lost interest in you.'
    },
    TSUYU: () => {
      const on = this.game.env.shower()
      if (on === null) return 'This job sets its own weather.'
      return on ? 'Rain is on its way.' : 'The rain is clearing.'
    },
    JISA: () => {
      const { env } = this.game
      env.hour = env.night > 0.5 ? 10 : 22
      return env.hour === 10 ? 'Good morning.' : 'Good evening.'
    },
  }

  private flip(on: boolean, what: string) {
    return `${what}: ${on ? 'on' : 'off'}.`
  }

  /** Runs a code and says what it did, or returns null when there is no such code. */
  enter(text: string): string | null {
    const word = text.toUpperCase().replace(/[^A-Z]/g, '')
    const code = Object.hasOwn(this.codes, word) ? this.codes[word] : undefined
    const spec = Object.values(SPECS).find((s) => !s.boat && s.name.split(' ')[0].toUpperCase() === word)
    if (!code && !spec) return null
    if (this.game.busy) return 'Not right now. Try again in a moment.'
    return code ? code() : this.park(spec!.id)
  }

  /** Any car or bike, called by the first word of its name, appears beside the player. */
  private park(id: string) {
    const g = this.game
    const p = g.player
    const { name } = SPECS[id]
    if (p.car || p.move || p.riding || p.swimming) return `You have to be on foot to get the ${name}.`
    if (g.rooms.inside) return `There is no room for the ${name} in here.`
    const { x, y, z } = p.pos
    for (let i = 0; i < 12; i++) {
      // Ahead first, then further round to either side.
      const a = p.camYaw + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * (Math.PI / 6)
      const [dx, dz] = [Math.sin(a), Math.cos(a)]
      const [cx, cz] = [x + dx * 5, z + dz * 5]
      const solid = LAYER.WORLD | LAYER.CAR | LAYER.PROP
      if (g.phys.cast(x, y + 0.8, z, dx, 0, dz, 8, solid)) continue
      if (g.vehicles.some((v) => dist2(v.pos.x, v.pos.z, cx, cz) < 5 && Math.abs(v.pos.y - y) < 4)) continue
      const floor = g.phys.cast(cx, y + 1, cz, 0, -1, 0, 2.5, LAYER.WORLD)
      if (!floor) continue
      const top = y + 1 - floor.timeOfImpact
      g.addVehicle(SPECS[id], cx, top + 0.1 - groundY(cx, cz), cz, a)
      return `Your ${name} is waiting next to you.`
    }
    return 'There is no room here. Try a wider street.'
  }
}
