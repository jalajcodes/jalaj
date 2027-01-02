// Lap times for the race tracks in Tokyo Bay Nights, in tables prefixed `tokyo_`. The browser reports the time, so the
// same caveat as for the scores applies: a run id, the real time that passed and rate limits raise the bar, no more.
import { FIELDS, GAP, MAX_SECONDS, unpack } from '../src/games/tokyo-bay-nights/tape'
import { trackOf, type Track } from '../src/games/tokyo-bay-nights/tracks'
import { BAD_NAME, HOUR, WEEK_MS, cleanName, fail, ipHash, json, readBody, type D1Database } from './shared'

const TOP_N = 20
const MAX_LAP_MS = 10 * 60 * 1000
const MAX_RUN_AGE_MS = 2 * HOUR
// The run starts when its request arrives, which is a little after the lights in the game.
const LATE_START_MS = 3000
// How close a recorded path has to come to the start line, and to each bend of a street track.
const LINE_REACH = 35
const BEND_REACH = 24
const MAX_SPEED = 100
const MAX_BODY = 40_000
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
  'Koma 50',
  'Tombo 400',
  'Raiden RR',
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
      db.prepare('CREATE TABLE IF NOT EXISTS tokyo_ghosts (lap_id INTEGER PRIMARY KEY, tape TEXT NOT NULL)'),
      db.prepare('CREATE INDEX IF NOT EXISTS tokyo_runs_ip ON tokyo_runs (ip_hash, started_at)'),
    ])
    .then(async () => {
      // The table is older than the second track.
      try {
        await db.prepare('SELECT track FROM tokyo_laps LIMIT 1').first()
      } catch {
        // Another instance may be adding it at the same moment, and then the next query shows whether it is there.
        await db
          .prepare("ALTER TABLE tokyo_laps ADD COLUMN track TEXT NOT NULL DEFAULT 'loop'")
          .run()
          .catch(() => {})
        await db.prepare('SELECT track FROM tokyo_laps LIMIT 1').first()
      }
      await db.prepare('CREATE INDEX IF NOT EXISTS tokyo_laps_track ON tokyo_laps (track, time_ms)').run()
    })
    .catch((e) => {
      ready = null
      throw e
    }))

interface LapRow {
  id: number
  name: string
  time: number
  car: string
  at: number
}

/** Whether a recorded path is one lap of the track, driven at a possible speed in the time given. */
const drivable = (tape: string, seconds: number, track: Track) => {
  const s = unpack(tape)
  if (!s) return false
  const n = s.length / FIELDS
  if (Math.abs(n - seconds / GAP) > 3) return false
  const atLine = (i: number) => Math.hypot(s[i * FIELDS] - track.line.x, s[i * FIELDS + 2] - track.line.z) < LINE_REACH
  if (!atLine(0) || !atLine(n - 1)) return false
  let metres = 0
  let bends = 0
  for (let i = FIELDS; i < s.length; i += FIELDS) {
    const d = Math.hypot(s[i] - s[i - FIELDS], s[i + 2] - s[i + 2 - FIELDS])
    if (d > MAX_SPEED * GAP) return false
    metres += d
    const bend = track.corners[bends]
    if (bend && Math.hypot(s[i] - bend[0], s[i + 2] - bend[1]) < BEND_REACH) bends++
  }
  return metres > track.metres && bends === track.corners.length
}

/** Each name's quickest lap. SQLite takes the other columns from the row that holds the MIN. */
const fastest = async (db: D1Database, track: string, since = 0) =>
  (
    await db
      .prepare(
        `SELECT l.*, EXISTS (SELECT 1 FROM tokyo_ghosts g WHERE g.lap_id = l.id) AS ghost FROM (
          SELECT id, name, MIN(time_ms) AS time, car, created_at AS at FROM tokyo_laps WHERE track = ? AND created_at >= ? GROUP BY lower(name)
        ) l ORDER BY l.time, l.at LIMIT ?`,
      )
      .bind(track, since, TOP_N)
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
    const track = trackOf(url.searchParams.get('track') ?? 'loop')
    if (!track) return fail(404, 'There is no such track.')
    return json({ laps: await fastest(db, track.id, since) }, 200, { 'cache-control': 'public, max-age=15' })
  }

  // GET /api/laps/:id/ghost: a lap and its recorded path, to race against
  const ghost = url.pathname.match(/^\/api\/laps\/(\d+)\/ghost$/)
  if (ghost && request.method === 'GET') {
    const row = await db
      .prepare(
        'SELECT l.name, l.time_ms AS time, l.car, l.track, g.tape FROM tokyo_ghosts g JOIN tokyo_laps l ON l.id = g.lap_id WHERE g.lap_id = ?',
      )
      .bind(Number(ghost[1]))
      .first<{ name: string; time: number; car: string; track: string; tape: string }>()
    return row ? json(row, 200, { 'cache-control': 'public, max-age=3600' }) : fail(404, 'That lap was not recorded.')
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

  // POST /api/laps: post a lap { runId, name, time, car, track, tape }, with the time in milliseconds
  if (url.pathname === '/api/laps' && request.method === 'POST') {
    const body = await readBody(request, MAX_BODY)
    if (!body || typeof body.runId !== 'string') return fail(400, 'Bad request')
    const name = cleanName(body.name)
    if (!name) return fail(422, BAD_NAME)
    const { time, car, tape } = body
    // Games opened before there was a choice of track do not say which.
    const track = trackOf(body.track ?? 'loop')
    if (!track) return fail(422, 'There is no such track.')
    if (typeof car !== 'string' || !CARS.includes(car)) return fail(422, 'That car is not in the game.')
    if (typeof time !== 'number' || !Number.isInteger(time) || time < track.minMs || time > MAX_LAP_MS)
      return fail(422, 'That lap time is not possible.')
    const recorded = time < MAX_SECONDS * 1000
    if (recorded && typeof tape !== 'string') return fail(422, 'Reload the game, then race again to post a time.')
    if (recorded && !drivable(tape as string, time / 1000, track)) return fail(422, 'That lap time is not possible.')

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

    await db.batch([
      db
        .prepare('INSERT INTO tokyo_laps (name, time_ms, car, created_at, ip_hash, track) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(name, time, car, now, ip, track.id),
      ...(recorded
        ? [db.prepare('INSERT INTO tokyo_ghosts (lap_id, tape) VALUES (last_insert_rowid(), ?)').bind(tape)]
        : []),
      // Only a name's fastest lap is on the board, so the other recordings can go.
      db
        .prepare(
          `DELETE FROM tokyo_ghosts WHERE lap_id IN (SELECT id FROM tokyo_laps WHERE lower(name) = lower(?1) AND track = ?2)
            AND lap_id <> (SELECT id FROM tokyo_laps WHERE lower(name) = lower(?1) AND track = ?2 ORDER BY time_ms, created_at LIMIT 1)`,
        )
        .bind(name, track.id),
    ])
    const best = await db
      .prepare('SELECT MIN(time_ms) AS time FROM tokyo_laps WHERE lower(name) = lower(?) AND track = ?')
      .bind(name, track.id)
      .first<{ time: number }>()
    const ahead = await db
      .prepare(
        'SELECT COUNT(DISTINCT lower(name)) AS n FROM tokyo_laps WHERE time_ms < ? AND lower(name) <> lower(?) AND track = ?',
      )
      .bind(best?.time ?? time, name, track.id)
      .first<{ n: number }>()
    return json({ name, best: best?.time ?? time, rank: (ahead?.n ?? 0) + 1, laps: await fastest(db, track.id) })
  }

  return fail(405, 'Method not allowed')
}

export async function adminLaps(request: Request, db: D1Database, url: URL): Promise<Response> {
  await init(db)
  if (url.pathname === '/api/admin/laps' && request.method === 'GET') {
    const rows = await db
      .prepare(
        'SELECT id, name, time_ms AS time, car, track, created_at AS at FROM tokyo_laps ORDER BY created_at DESC LIMIT 200',
      )
      .all<LapRow>()
    return json({ laps: rows.results })
  }
  const m = url.pathname.match(/^\/api\/admin\/laps\/(\d+)$/)
  if (m && request.method === 'DELETE') {
    const r = await db.prepare('DELETE FROM tokyo_laps WHERE id = ?').bind(Number(m[1])).run()
    await db.prepare('DELETE FROM tokyo_ghosts WHERE lap_id = ?').bind(Number(m[1])).run()
    return json({ deleted: r.meta.changes })
  }
  return fail(404, 'Not found')
}
