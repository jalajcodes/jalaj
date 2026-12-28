// The path of a lap, ten samples a second, packed so that it fits in a small request. The Worker imports this too, so
// it must not depend on three.js or the page.

/** Seconds between samples. The last sample is the finish, so it can come sooner. */
export const GAP = 0.1
/** Numbers in a sample: position x, y, z and rotation x, y, z, w. */
export const FIELDS = 7
export const MAX_SECONDS = 180
const SCALE = [32, 32, 32, 32767, 32767, 32767, 32767]

export function pack(samples: number[]) {
  const ints = Int16Array.from(samples, (v, i) => Math.round(v * SCALE[i % FIELDS]))
  let s = ''
  for (const b of new Uint8Array(ints.buffer)) s += String.fromCharCode(b)
  return btoa(s)
}

export function unpack(tape: string): Float32Array<ArrayBuffer> | null {
  let s: string
  try {
    s = atob(tape)
  } catch {
    return null
  }
  if (!s.length || s.length % (FIELDS * 2)) return null
  const ints = new Int16Array(Uint8Array.from(s, (c) => c.charCodeAt(0)).buffer)
  return Float32Array.from(ints, (v, i) => v / SCALE[i % FIELDS])
}
