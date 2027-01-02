import * as THREE from 'three/webgpu'
import { pass } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { Game, PAINTS, SHOWROOM, UPGRADES } from './game'
import type { Rival } from './ghost'
import { Hud } from './hud'
import { Input } from './input'
import { Laps, lapTime } from './laps'
import { Photo } from './photo'
import { Todoke } from './todoke'
import { trackOf } from './tracks'
import { SPECS } from './vehicle'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>('view')
const store = {
  get: (k: string, d: string) => {
    try {
      return localStorage.getItem(`tokyo-bay-nights:${k}`) ?? d
    } catch {
      return d
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(`tokyo-bay-nights:${k}`, v)
    } catch {}
  },
}
type Mode = 'title' | 'play' | 'pause' | 'map' | 'garage' | 'photo' | 'laps' | 'arcade'

/** Opened with #fps in the address: how fast this device runs the game, and where the time goes. */
function speedometer(renderer: THREE.WebGPURenderer) {
  const box = document.createElement('output')
  box.style.cssText =
    'position:fixed;z-index:9;top:50%;left:8px;padding:6px 8px;background:#000c;color:#fff;font:12px/1.4 monospace;white-space:pre;pointer-events:none'
  document.body.append(box)
  const api = 'gpu' in navigator && !('gl' in renderer.backend) ? 'WebGPU' : 'WebGL 2'
  let since = 0
  let frames = 0
  let logic = 0
  let draw = 0
  return (now: number, a: number, b: number, quality: string) => {
    since ||= now
    frames++
    logic += a
    draw += b
    if (now - since < 1000) return
    const fps = (frames * 1000) / (now - since)
    box.textContent = `${fps.toFixed(0)} fps\n${api}, ${quality}\nlogic ${(logic / frames).toFixed(1)} ms\ndraw ${(draw / frames).toFixed(1)} ms`
    since = now
    frames = logic = draw = 0
  }
}

async function boot() {
  const progress = async (p: number, label: string) => {
    $('bar').style.width = `${p * 100}%`
    $('loading').textContent = label
    await new Promise((r) => setTimeout(r, 30))
  }
  await progress(0.05, 'Finding the graphics card')
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  await renderer.init()
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05

  const input = new Input(canvas)
  const game = new Game(new Hud(), input)
  await game.init(progress)

  const pipeline = new THREE.RenderPipeline(renderer)
  const scenePass = pass(game.scene, game.camera)
  const color: any = scenePass.getTextureNode()
  const glow: any = bloom(color, 0.32, 0.5, 1)
  let quality = store.get('quality', matchMedia('(pointer: coarse)').matches ? 'low' : 'high')
  let mirrored = false
  const applyQuality = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, { low: 0.8, medium: 1.15, high: 1.5 }[quality] ?? 1.15))
    pipeline.outputNode = quality === 'low' ? color : color.add(glow)
    pipeline.needsUpdate = true
    game.env.sun.castShadow = quality !== 'low'
    if (quality !== 'high') game.city.wet(false)
    mirrored = false
    resize()
  }
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false)
    game.camera.aspect = innerWidth / innerHeight
    game.camera.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  applyQuality()

  let mode: Mode = 'title'
  const photo = new Photo(game, input)
  const go = (m: Mode) => {
    if (m === 'photo' && game.rooms.inside) {
      game.hud.toast('No photos in here', 'Step outside first.', 3)
      m = 'play'
    }
    if (mode === 'photo' && m !== 'photo') photo.close()
    if (m === 'photo') openPhoto()
    mode = m
    document.body.dataset.mode = m
    input.reset()
    input.enabled = m === 'play' || m === 'photo'
    input.needLock = m === 'photo'
    if (m === 'play') input.lock()
    else if (document.pointerLockElement) document.exitPointerLock()
    if (m !== 'title') game.audio.suspend(m !== 'play' && m !== 'arcade')
    if (m === 'map') game.hud.drawBig()
    if (m === 'laps') laps.open()
    if (m === 'garage') {
      drawGarage()
      $('leave').focus({ preventScroll: true })
      $('garage').scrollTop = 0
    }
    if (m === 'pause') {
      game.save()
      code.value = $('cheat-msg').textContent = ''
      $('stats').textContent =
        `Jobs ${game.missions.index} of ${game.missions.total}, daruma ${game.found.length} of ${game.city.collectibles.length}, best jump ${game.bestJump} m, best drift ${game.bestDrift.toLocaleString('en')}`
      $('resume').focus()
    }
  }
  let rival: Rival | null = null
  const start = () => {
    game.audio.start()
    game.demo = false
    go('play')
    if (rival && game.missions.race(rival)) return
    game.hud.toast('Tokyo Bay, after dark', 'Follow the amber marker to Kuroda Motors.', 6)
  }
  const drawGarage = () => {
    $('wallet').textContent = `¥${Math.round(game.player.money).toLocaleString('en')}`
    $('garage-t').textContent = SPECS[game.current].name
    $('fleet').replaceChildren(
      ...SHOWROOM.map(({ id, cost }) => {
        const s = SPECS[id]
        const li = document.createElement('li')
        const name = document.createElement('b')
        name.textContent = s.name
        const about = document.createElement('span')
        about.textContent = `${Math.round(s.top * 3.6)} km/h`
        const b = document.createElement('button')
        const mine = !!game.owned[id]
        b.textContent = id === game.current ? 'Driving' : mine ? 'Drive' : `¥${cost.toLocaleString('en')}`
        b.disabled = id === game.current || (!mine && game.player.money < cost)
        b.setAttribute('aria-label', `${b.textContent}, ${s.name}`)
        b.addEventListener('click', () => {
          if (mine) game.choose(id)
          else game.buy(id)
          drawGarage()
          $('leave').focus({ preventScroll: true })
        })
        li.classList.toggle('mine', mine)
        li.append(name, about, b)
        return li
      }),
    )
    $('upgrades').replaceChildren(
      ...UPGRADES.map((u) => {
        const level = game.tune[u.id]
        const cost = u.cost[level]
        const li = document.createElement('li')
        const name = document.createElement('b')
        name.textContent = u.name
        const does = document.createElement('span')
        does.textContent = u.does
        const pips = document.createElement('i')
        pips.setAttribute('aria-label', `Level ${level} of ${u.cost.length}`)
        for (let i = 0; i < u.cost.length; i++) {
          const pip = document.createElement('b')
          pip.classList.toggle('lit', i < level)
          pips.append(pip)
        }
        const buy = document.createElement('button')
        buy.textContent = cost === undefined ? 'Fully tuned' : `¥${cost.toLocaleString('en')}`
        buy.disabled = cost === undefined || game.player.money < cost
        buy.addEventListener('click', () => {
          game.upgrade(u.id)
          drawGarage()
          $('upgrades').querySelectorAll('button')[UPGRADES.indexOf(u)].focus()
        })
        li.append(name, does, pips, buy)
        return li
      }),
    )
    $('paints').replaceChildren(
      ...PAINTS.map((c, i) => {
        const b = document.createElement('button')
        b.style.background = c
        b.setAttribute('aria-label', `Paint ${i + 1}`)
        b.setAttribute('aria-pressed', String(game.paint === c))
        b.addEventListener('click', () => {
          game.respray(c)
          drawGarage()
          $('paints').querySelectorAll('button')[i].focus()
        })
        return b
      }),
    )
  }
  game.onGarage = () => go('garage')
  const todoke = new Todoke($<HTMLCanvasElement>('cabinet'))
  todoke.best = +store.get('todoke', '0') || 0
  todoke.sound = (n, s) => game.audio.blip(n, s)
  const insert = () => {
    $('todoke-over').hidden = true
    todoke.start()
  }
  todoke.onOver = (score, record) => {
    store.set('todoke', String(todoke.best))
    const won = Math.min(300, Math.floor(score / 10))
    if (won) game.earn(won, 'Todoke')
    $('todoke-t').textContent = record && score ? `New best: ${score}` : `Game over: ${score}`
    $('todoke-won').textContent = won ? `The machine pays out ¥${won}.` : 'Deliver some parcels to win cash.'
    const again = $<HTMLButtonElement>('todoke-again')
    again.disabled = game.player.money < 10
    $('todoke-over').hidden = false
    ;(again.disabled ? $('todoke-leave') : again).focus()
  }
  game.rooms.onPlay = () => {
    insert()
    go('arcade')
  }
  $('todoke-again').addEventListener('click', () => {
    game.earn(-10)
    insert()
  })
  $('todoke-leave').addEventListener('click', () => go('play'))
  $('todoke-quit').addEventListener('click', () => go('play'))
  $('arcade').addEventListener('pointerdown', (e) => {
    const r = $('cabinet').getBoundingClientRect()
    if (!(e.target as HTMLElement).closest('button')) todoke.move(e.clientX < r.left + r.width / 2 ? -1 : 1)
  })
  addEventListener('keydown', (e) => {
    if (mode !== 'arcade') return
    const d = { ArrowLeft: -1, KeyA: -1, ArrowRight: 1, KeyD: 1 }[e.code]
    if (d && !e.repeat) todoke.move(d)
  })
  const laps = new Laps(game, store, () => go('play'))
  const raceId = new URLSearchParams(location.search).get('race')
  const linked = raceId && /^\d+$/.test(raceId) ? laps.linked(raceId) : null
  game.onRace = () => laps.start()
  // The race still has to pay out in this same step, so the screen waits for it.
  game.onLap = (lap, rival) => {
    laps.finish(lap, rival)
    queueMicrotask(() => go('laps'))
  }
  $('to-laps').addEventListener('click', () => go('laps'))
  $('laps-close').addEventListener('click', () => go('play'))
  $('leave').addEventListener('click', () => go('play'))

  const field = (id: string) => $<HTMLInputElement>(id)
  const setPhoto = () => {
    photo.fov = +field('p-zoom').value
    photo.tilt = +field('p-tilt').value
    photo.set(+field('p-hour').value, field('p-rain').checked)
  }
  const openPhoto = () => {
    photo.open()
    field('p-zoom').value = '55'
    field('p-tilt').value = '0'
    field('p-hour').value = String(Math.min(23.9, game.env.hour))
    field('p-rain').checked = game.env.rain > 0.3
  }
  for (const id of ['p-zoom', 'p-tilt', 'p-hour', 'p-rain']) field(id).addEventListener('input', setPhoto)
  let snap = false
  $('p-save').addEventListener('click', () => (snap = true))
  $('p-close').addEventListener('click', () => go('play'))
  $('to-photo').addEventListener('click', () => go('photo'))
  const code = $<HTMLInputElement>('code')
  // The menu's own keys, like P and M, are letters in a code here.
  code.addEventListener('keydown', (e) => e.stopPropagation())
  $('cheat').addEventListener('submit', (e) => {
    e.preventDefault()
    const did = game.cheats.enter(code.value)
    $('cheat-msg').textContent = did ?? 'That is not a code.'
    if (did) code.value = ''
    if (input.touch) code.blur()
  })
  $('start').addEventListener('click', start)
  $('resume').addEventListener('click', () => go('play'))
  $('closemap').addEventListener('click', () => go('play'))
  let sure = false
  $('wipe').addEventListener('click', () => {
    if (!sure) {
      sure = true
      $('wipe').textContent = 'Erase progress? Press again'
      return
    }
    Game.wipe()
    location.reload()
  })
  const q = $<HTMLSelectElement>('quality')
  q.value = quality
  q.addEventListener('change', () => {
    store.set('quality', (quality = q.value))
    applyQuality()
    warm()
  })
  const range = (id: string, d: string, fn: (v: number) => void) => {
    const e = $<HTMLInputElement>(id)
    e.value = store.get(id, d)
    fn(+e.value)
    e.addEventListener('input', () => {
      store.set(id, e.value)
      fn(+e.value)
    })
  }
  const assist = $<HTMLInputElement>('assist')
  assist.checked = store.get('assist', 'on') === 'on'
  game.player.assist = assist.checked
  assist.addEventListener('change', () => {
    game.player.assist = assist.checked
    store.set('assist', assist.checked ? 'on' : 'off')
  })
  range('volume', '0.7', (v) => game.audio.setVolume(v))
  range('sensitivity', '1', (v) => (input.sensitivity = v))

  let hadLock = false
  document.addEventListener('pointerlockchange', () => {
    const on = !!document.pointerLockElement
    // Granted late, after a menu has opened.
    if (on && mode !== 'play' && mode !== 'photo') return document.exitPointerLock()
    if (hadLock && !on && mode === 'play') go('pause')
    document.body.classList.toggle('looking', on && mode === 'photo')
    hadLock = on
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (mode === 'play' || mode === 'photo' || mode === 'arcade')) go('pause')
  })
  addEventListener('pagehide', () => game.save())
  const useTouch = (on = true) => {
    input.touch = on
    document.body.classList.toggle('touch', on)
  }
  addEventListener('pointermove', (e) => e.pointerType === 'mouse' && input.touch && useTouch(false), true)
  addEventListener('pointerdown', (e) => e.pointerType === 'touch' && !input.touch && useTouch(), true)
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) useTouch()
  $('prompt').addEventListener('pointerdown', () => game.offer && input.tap(game.offer))
  input.bindTouch($('touch'))
  $('weapon').addEventListener('pointerdown', () => input.tap('WheelDown'))
  $('t-pause').addEventListener('click', () => go('pause'))

  await progress(0.95, 'Compiling shaders')
  const pm = new THREE.PMREMGenerator(renderer)
  game.update(1 / 60)
  const skyOnly = new THREE.Scene()
  skyOnly.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(50, 16, 12),
      new THREE.MeshBasicNodeMaterial({ color: '#9fb9c4', side: THREE.BackSide }),
    ),
  )
  const band = new THREE.Mesh(
    new THREE.SphereGeometry(49, 24, 4, 0, 7, 1.35, 0.3),
    new THREE.MeshBasicNodeMaterial({ color: '#ffe2ba', side: THREE.BackSide }),
  )
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(48, 24).rotateX(-Math.PI / 2).translate(0, -4, 0),
    new THREE.MeshBasicNodeMaterial({ color: '#3b4144' }),
  )
  skyOnly.add(band, floor)
  game.scene.environment = pm.fromScene(skyOnly).texture

  /** Draws everything once, including what is hidden or off screen, so rain and first shots do not stop to build shaders. */
  const warm = () => {
    const was: [THREE.Object3D, boolean, boolean][] = []
    game.scene.traverse((o) => {
      was.push([o, o.visible, o.frustumCulled])
      o.visible = true
      o.frustumCulled = false
    })
    if (quality === 'high') game.city.wet(true)
    pipeline.render()
    game.city.wet(false)
    mirrored = false
    for (const [o, visible, culled] of was) {
      o.visible = visible
      o.frustumCulled = culled
    }
  }
  warm()

  const clock = new THREE.Timer()
  let slow = 0
  const meter = location.hash === '#fps' ? speedometer(renderer) : undefined
  renderer.setAnimationLoop((now: number) => {
    clock.update(now)
    const dt = Math.min(0.1, clock.getDelta())
    if (mode === 'photo') {
      if (input.tapped('Escape', 'KeyC') && !document.pointerLockElement) return go('play')
      if (input.tapped('Enter')) snap = true
      photo.update(dt)
      pipeline.render()
      if (snap) {
        snap = false
        void photo.save(canvas)
      }
      return
    }
    if (mode === 'arcade') {
      if (input.tapped('Escape')) return go('play')
      todoke.update(Math.min(dt, 0.05))
      todoke.draw()
      input.endFrame()
      return
    }
    if (mode === 'play') {
      if (input.tapped('Escape', 'KeyP')) return go('pause')
      if (input.tapped('KeyM', 'Tab')) return go('map')
      if (input.tapped('KeyT')) {
        go('pause')
        return code.focus()
      }
      if (input.tapped('KeyC') && !game.busy) return go('photo')
    } else if (mode === 'pause' || mode === 'map' || mode === 'garage' || mode === 'laps') {
      if (mode === 'laps') {
        if (input.tapped('Escape')) return go('play')
      } else if (mode === 'garage') {
        if (input.tapped('Escape', 'KeyE')) return go('play')
      } else if (
        input.tapped('KeyP', 'KeyM') ||
        (mode === 'map' && input.tapped('Tab')) ||
        (mode === 'map' && input.tapped('Escape'))
      )
        return go('play')
      input.endFrame()
      return
    }
    const began = performance.now()
    game.update(dt)
    const moved = performance.now()
    if (quality === 'high' && mirrored !== game.env.wet > 0.05) game.city.wet((mirrored = !mirrored))
    pipeline.render()
    meter?.(now, moved - began, performance.now() - moved, quality)
    slow = dt > 1 / 28 ? slow + dt : Math.max(0, slow - dt * 2)
    if (slow > 6 && mode === 'play' && quality !== 'low') {
      quality = q.value = quality === 'high' ? 'medium' : 'low'
      slow = 0
      applyQuality()
    }
  })
  if (linked) {
    rival = await linked
    const lede = $('lede')
    if (rival) {
      lede.textContent = `One lap of the ${trackOf(rival.track)!.name} in a ${rival.car}, the car ${rival.name} drove. The see-through car is their lap.`
      $('start').textContent = `Race ${rival.name}: ${lapTime(rival.time)}`
      $('no-race').hidden = false
    } else lede.textContent = 'That lap could not be loaded, but the city is open.'
  }
  document.body.dataset.mode = 'title'
  $('start').focus()
  if (import.meta.env.DEV) Object.assign(window, { game, renderer, THREE })
}

boot().catch((e) => {
  console.error(e)
  document.body.dataset.mode = 'error'
})
