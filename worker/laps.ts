// Lap times for the Bay Loop in Tokyo Bay Nights, in tables prefixed `tokyo_`. The browser reports the time, so the
// same caveat as for the scores applies: a run id, the real time that passed and rate limits raise the bar, no more.
import { BAD_NAME, HOUR, WEEK_MS, cleanName, fail, ipHash, json, readBody, type D1Database } from './shared'

const TOP_N = 20
// 2,330 m from a standing start. The quickest car tops out at 63 m/s.
const MIN_LAP_MS = 38_000
const MAX_LAP_MS = 10 * 60 * 1000
const MAX_RUN_AGE_MS = 2 * HOUR
// The run starts when its request arrives, which is a little after the lights in the game.
const LATE_START_MS = 3000
const LAPS_PER_HOUR = 20
const RUNS_PER_HOUR = 60
const CARS = [
  'Mame 660',
  'Hinode',
  'Tsubame GT',
  'Hayate R',
  'Kaze S',
  'Oni 390',
  'Ryusei X',
  'Hakobi van',
  'Minato taxi',
  'Patrol car',
]

let ready: Promise<unknown> | null = null
const init = (db: D1Database) =>
  (ready ??= db
    .batch([
      db.prepare(
        'CREATE TABLE IF NOT EXISTS tokyo_laps (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, time_ms INTEGER NOT NULL, car TEXT NOT NULL, created_at INTEGER NOT NULL, ip_hash TEXT NOT NULL)',
      ),
      db.prepare('CREATE INDEX IF NOT EXISTS tokyo_laps_rank ON tokyo_laps (time_ms, created_at)'),
      db.prepare('CREATE INDEX IF NOT EXISTS tokyo_laps_ip ON tokyo_laps (ip_hash, created_at)'),
      db.prepare(
        'CREATE TABLE IF NOT EXISTS tokyo_runs (id TEXT PRIMARY KEY, started_at INTEGER NOT NULL, ip_hash TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0)',
      ),
      db.prepare('CREATE INDEX IF NOT EXISTS tokyo_runs_ip ON tokyo_runs (ip_hash, started_at)'),
    ])
    .catch((e) => {
      ready = null
      throw e
    }))

interface LapRow {
  name: string
  time: number
  car: string
  at: number
}
/** Each name's quickest lap. SQLite takes the other columns from the row that holds the MIN. */
const fastest = async (db: D1Database, since = 0) =>
  (
    await db
      .prepare(
        'SELECT name, MIN(time_ms) AS time, car, created_at AS at FROM tokyo_laps WHERE created_at >= ? GROUP BY lower(name) ORDER BY time, at LIMIT ?',
      )
      .bind(since, TOP_N)
      .all<LapRow>()
  ).results

const recent = async (db: D1Database, table: 'laps' | 'runs', ip: string, now: number) => {
  const at = table === 'laps' ? 'created_at' : 'started_at'
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM tokyo_${table} WHERE ip_hash = ? AND ${at} > ?`)
    .bind(ip, now - HOUR)
    .first<{ n: number }>()
  return row?.n ?? 0
}

export async function laps(request: Request, db: D1Database, url: URL): Promise<Response> {
  await init(db)
  const now = Date.now()

  // GET /api/laps: the fastest laps
  if (url.pathname === '/api/laps' && request.method === 'GET') {
    const since = url.searchParams.get('period') === 'week' ? now - WEEK_MS : 0
    return json({ laps: await fastest(db, since) }, 200, { 'cache-control': 'public, max-age=15' })
  }

  // POST /api/laps/start: called when a race starts. The id it returns is needed to post the lap.
  if (url.pathname === '/api/laps/start' && request.method === 'POST') {
    const ip = await ipHash(request)
    if ((await recent(db, 'runs', ip, now)) >= RUNS_PER_HOUR) return fail(429, 'Too many races started. Try later.')
    const runId = crypto.randomUUID()
    await db.batch([
      db.prepare('INSERT INTO tokyo_runs (id, started_at, ip_hash) VALUES (?, ?, ?)').bind(runId, now, ip),
      db.prepare('DELETE FROM tokyo_runs WHERE started_at < ?').bind(now - 24 * HOUR),
    ])
    return json({ runId })
  }

  // POST /api/laps: post a lap { runId, name, time, car }, with the time in milliseconds
  if (url.pathname === '/api/laps' && request.method === 'POST') {
    const body = await readBody(request)
    if (!body || typeof body.runId !== 'string') return fail(400, 'Bad request')
    const name = cleanName(body.name)
    if (!name) return fail(422, BAD_NAME)
    const { time, car } = body
    if (typeof car !== 'string' || !CARS.includes(car)) return fail(422, 'That car is not in the game.')
    if (typeof time !== 'number' || !Number.isInteger(time) || time < MIN_LAP_MS || time > MAX_LAP_MS)
      return fail(422, 'That lap time is not possible.')

    const run = await db
      .prepare('SELECT started_at, used FROM tokyo_runs WHERE id = ?')
      .bind(body.runId)
      .first<{ started_at: number; used: number }>()
    if (!run) return fail(404, 'That race was not found. Race again to post a time.')
    if (run.used) return fail(409, 'That lap is already posted.')
    if (now - run.started_at > MAX_RUN_AGE_MS) return fail(409, 'That race is too old. Race again.')
    if (now - run.started_at < time - LATE_START_MS) return fail(422, 'That lap time is not possible.')

    const ip = await ipHash(request)
    if ((await recent(db, 'laps', ip, now)) >= LAPS_PER_HOUR)
      return fail(429, 'That is plenty for one hour. Try again later.')

    // Claim the run first so the same lap cannot be posted twice, even by parallel requests.
    const claimed = await db.prepare('UPDATE tokyo_runs SET used = 1 WHERE id = ? AND used = 0').bind(body.runId).run()
    if (claimed.meta.changes !== 1) return fail(409, 'That lap is already posted.')

    await db
      .prepare('INSERT INTO tokyo_laps (name, time_ms, car, created_at, ip_hash) VALUES (?, ?, ?, ?, ?)')
      .bind(name, time, car, now, ip)
      .run()
    const best = await db
      .prepare('SELECT MIN(time_ms) AS time FROM tokyo_laps WHERE lower(name) = lower(?)')
      .bind(name)
      .first<{ time: number }>()
    const ahead = await db
      .prepare('SELECT COUNT(DISTINCT lower(name)) AS n FROM tokyo_laps WHERE time_ms < ? AND lower(name) <> lower(?)')
      .bind(best?.time ?? time, name)
      .first<{ n: number }>()
    return json({ name, best: best?.time ?? time, rank: (ahead?.n ?? 0) + 1, laps: await fastest(db) })
  }

  return fail(405, 'Method not allowed')
}

export async function adminLaps(request: Request, db: D1Database, url: URL): Promise<Response> {
  await init(db)
  if (url.pathname === '/api/admin/laps' && request.method === 'GET') {
    const rows = await db
      .prepare(
        'SELECT id, name, time_ms AS time, car, created_at AS at FROM tokyo_laps ORDER BY created_at DESC LIMIT 200',
      )
      .all<LapRow & { id: number }>()
    return json({ laps: rows.results })
  }
  const m = url.pathname.match(/^\/api\/admin\/laps\/(\d+)$/)
  if (m && request.method === 'DELETE') {
    const r = await db.prepare('DELETE FROM tokyo_laps WHERE id = ?').bind(Number(m[1])).run()
    return json({ deleted: r.meta.changes })
  }
  return fail(404, 'Not found')
}
