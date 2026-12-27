import * as THREE from 'three/webgpu'
import { pass } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { Game } from './game'
import { Hud } from './hud'
import { Input } from './input'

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
type Mode = 'title' | 'play' | 'pause' | 'map'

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
  const applyQuality = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, { low: 0.8, medium: 1.15, high: 1.5 }[quality] ?? 1.15))
    pipeline.outputNode = quality === 'low' ? color : color.add(glow)
    pipeline.needsUpdate = true
    game.env.sun.castShadow = quality !== 'low'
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
  const go = (m: Mode) => {
    mode = m
    document.body.dataset.mode = m
    input.reset()
    input.enabled = m === 'play'
    if (m === 'play') input.lock()
    else if (document.pointerLockElement) document.exitPointerLock()
    if (m !== 'title') game.audio.suspend(m !== 'play')
    if (m === 'map') game.hud.drawBig()
    if (m === 'pause') {
      game.save()
      $('stats').textContent =
        `Jobs ${game.missions.index} of ${game.missions.total}, daruma ${game.found.length} of ${game.city.collectibles.length}, best jump ${game.bestJump} m`
      $('resume').focus()
    }
  }
  const start = () => {
    game.audio.start()
    game.demo = false
    go('play')
    game.hud.toast('Tokyo Bay, after dark', 'Follow the amber marker to Kuroda Motors.', 6)
  }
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
  range('volume', '0.7', (v) => game.audio.setVolume(v))
  range('sensitivity', '1', (v) => (input.sensitivity = v))

  let hadLock = false
  document.addEventListener('pointerlockchange', () => {
    const on = !!document.pointerLockElement
    if (hadLock && !on && mode === 'play') go('pause')
    hadLock = on
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && mode === 'play') go('pause')
  })
  addEventListener('pagehide', () => game.save())
  const firstTouch = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return
    removeEventListener('pointerdown', firstTouch, true)
    input.touch = true
    document.body.classList.add('touch')
  }
  addEventListener('pointerdown', firstTouch, true)
  input.bindTouch($('touch'))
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

  const clock = new THREE.Timer()
  let slow = 0
  renderer.setAnimationLoop((now: number) => {
    clock.update(now)
    const dt = Math.min(0.1, clock.getDelta())
    if (mode === 'play') {
      if (input.tapped('Escape', 'KeyP')) return go('pause')
      if (input.tapped('KeyM', 'Tab')) return go('map')
    } else if (mode === 'pause' || mode === 'map') {
      if (input.tapped('KeyP', 'KeyM', 'Tab') || (mode === 'map' && input.tapped('Escape'))) return go('play')
      input.endFrame()
      return
    }
    game.update(dt)
    pipeline.render()
    slow = dt > 1 / 28 ? slow + dt : Math.max(0, slow - dt * 2)
    if (slow > 6 && mode === 'play' && quality !== 'low') {
      quality = q.value = quality === 'high' ? 'medium' : 'low'
      slow = 0
      applyQuality()
    }
  })
  document.body.dataset.mode = 'title'
  $('start').focus()
  if (import.meta.env.DEV) Object.assign(window, { game, renderer, THREE })
}

boot().catch((e) => {
  console.error(e)
  document.body.dataset.mode = 'error'
})
