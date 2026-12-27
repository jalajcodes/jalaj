import * as THREE from 'three/webgpu'
import { clamp, wrapAngle } from './core'
import type { Game } from './game'
import type { Input } from './input'

/** A free camera around the frozen scene, with zoom, tilt, time of day and rain. */
export class Photo {
  private pos = new THREE.Vector3()
  private home = new THREE.Vector3()
  private yaw = 0
  private pitch = 0
  private was = { hour: 0, rain: 0, wet: 0, fov: 60 }
  fov = 55
  tilt = 0

  constructor(
    private game: Game,
    private input: Input,
  ) {}

  open() {
    const { camera, env, player } = this.game
    this.pos.copy(camera.position)
    this.home.copy(player.pos)
    const d = camera.getWorldDirection(new THREE.Vector3())
    this.yaw = Math.atan2(d.x, d.z)
    this.pitch = Math.asin(d.y)
    this.was = { hour: env.hour, rain: env.rain, wet: env.wet, fov: camera.fov }
    this.fov = 55
    this.tilt = 0
  }

  close() {
    const { camera, env } = this.game
    env.hour = this.was.hour
    env.rain = this.was.rain
    env.wet = this.was.wet
    camera.fov = this.was.fov
    camera.up.set(0, 1, 0)
  }

  set(hour: number, rain: boolean) {
    this.game.env.hour = hour
    this.game.env.rain = this.game.env.wet = rain ? 1 : 0
  }

  update(dt: number) {
    const { camera, env, phys } = this.game
    const f = this.input.read(dt)
    this.yaw = wrapAngle(this.yaw - f.dx * (this.fov / 60))
    this.pitch = clamp(this.pitch - f.dy * (this.fov / 60), -1.45, 1.45)
    const cp = Math.cos(this.pitch)
    const d = new THREE.Vector3(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp)
    const side = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw))
    const move = d.clone().multiplyScalar(f.y).addScaledVector(side, f.x)
    move.y += (f.jump ? 1 : 0) - (f.aim ? 1 : 0)
    const len = move.length()
    if (len > 0.01) {
      move.divideScalar(len)
      const step = Math.min(1, len) * (f.sprint ? 22 : 8) * dt
      const hit = phys.cast(this.pos.x, this.pos.y, this.pos.z, move.x, move.y, move.z, step + 0.4, 1)
      this.pos.addScaledVector(move, hit ? Math.max(0, hit.timeOfImpact - 0.4) : step)
      this.pos.sub(this.home).clampLength(0, 90).add(this.home)
      this.pos.y = Math.max(this.pos.y, -1)
    }
    camera.position.copy(this.pos)
    camera.up.set(0, 1, 0)
    camera.lookAt(this.pos.x + d.x, this.pos.y + d.y, this.pos.z + d.z)
    camera.rotateZ((this.tilt * Math.PI) / 180)
    camera.fov = this.fov
    camera.updateProjectionMatrix()
    env.update(0, this.pos, camera)
    this.input.endFrame()
  }

  /** Saves the canvas as a PNG. Call it straight after a render, while the frame is still there to read. */
  async save(canvas: HTMLCanvasElement) {
    const c = document.createElement('canvas')
    c.width = canvas.width
    c.height = canvas.height
    const g = c.getContext('2d')!
    g.drawImage(canvas, 0, 0)
    const px = Math.max(13, c.height * 0.022)
    g.font = `600 ${px}px Inter, sans-serif`
    g.textAlign = 'right'
    g.fillStyle = '#fff6e3'
    g.shadowColor = '#000c'
    g.shadowBlur = px / 3
    g.fillText('Tokyo Bay Nights · jalaj.fyi', c.width - px * 1.2, c.height - px * 1.2)
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
    if (!blob) return false
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `tokyo-bay-nights-${Date.now()}.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    return true
  }
}
