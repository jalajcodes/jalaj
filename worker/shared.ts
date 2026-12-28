// What the site's API features have in common.

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  run(): Promise<{ meta: { changes?: number } }>
  all<T = unknown>(): Promise<{ results: T[] }>
  first<T = unknown>(): Promise<T | null>
}
export interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch(statements: D1PreparedStatement[]): Promise<unknown[]>
}
export interface Env {
  DB: D1Database
  ADMIN_TOKEN?: string // set with `wrangler secret put ADMIN_TOKEN`; the admin routes are off without it
  GITHUB_TOKEN?: string // fine-grained PAT with Contents read/write on jalajcodes/jalaj
}

export const HOUR = 60 * 60 * 1000
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000

// Unambiguous profanity only, matched against the name with spaces and symbols removed.
const BLOCKED = ['fuck', 'shit', 'bitch', 'cunt', 'whore', 'slut', 'nigg', 'fagg', 'nazi', 'rape']

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  })
export const fail = (status: number, error: string) => json({ error }, status)

export const ipHash = async (request: Request) => {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}|jalaj.fyi`))
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export const cleanName = (raw: unknown) => {
  if (typeof raw !== 'string') return null
  const name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim()
  if (name.length < 2 || name.length > 16) return null
  if (!/^[\p{L}\p{N} ._-]+$/u.test(name)) return null
  const squashed = name.toLowerCase().replace(/[^a-z0-9]/g, '')
  return BLOCKED.some((w) => squashed.includes(w)) ? null : name
}

export async function readBody(request: Request, maxLen = 1024) {
  const text = await request.text()
  if (text.length > maxLen) return null
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return null
  }
}

/** Refusal for a name that `cleanName` turned down. */
export const BAD_NAME = 'Pick a different name: 2 to 16 letters, numbers or spaces, and keep it friendly.'
