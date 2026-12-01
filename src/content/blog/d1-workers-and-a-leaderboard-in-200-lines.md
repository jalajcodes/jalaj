---
title: 'D1, Workers and a leaderboard in 200 lines'
emoji: '🏆'
description: 'How the Shoot the Page leaderboard works — Cloudflare D1 for storage, a Worker for the API, rate limiting in one SQL statement, and a simple admin panel.'
date: 2026-12-11
tags: [cloudflare, d1, workers]
draft: true
---

This site has an Asteroids-style game where you shoot the page's own text. It has a leaderboard. The entire backend for that leaderboard — score submission, validation, rate limiting, top scores, admin panel — is about 200 lines of TypeScript in a single Cloudflare Worker, backed by a D1 database. No server, no container, no database to manage. Here is how it works.

## The setup

The site is built with Astro and deployed as static files on Cloudflare Workers. Most requests hit the static assets directly — `dist/` has all the HTML, CSS and JavaScript. But requests to `/api/*` get routed to a small Worker (`worker/index.ts`) that handles the leaderboard API.

The routing is one line in `wrangler.jsonc`:

```json
"run_worker_first": ["/api/*"]
```

Everything else is a static file. The Worker only wakes up when someone submits a score or fetches the leaderboard.

## Three endpoints

The API has three public endpoints:

**`POST /api/scores/start`** — the game calls this when it begins. It returns a run ID and a timestamp. This is the first anti-cheat measure: every score submission must reference a run that was started before the game ended.

**`POST /api/scores`** — submit a score. The body includes the run ID, a name (2–16 characters), and the score. The Worker validates everything before writing to D1.

**`GET /api/scores`** — returns the top 20 scores. An optional `?period=week` parameter filters to the last seven days.

That is the entire public API. Three endpoints, one file.

## D1: SQLite at the edge

Cloudflare D1 is SQLite running on Cloudflare's network. You bind it to a Worker in `wrangler.jsonc` and query it with standard SQL. No connection strings, no connection pools, no ORM.

The leaderboard uses two tables: `leaderboard_runs` (tracks active games) and `leaderboard_scores` (the actual scores). Both are created automatically on the first request — no migration step, no setup script.

The database is shared across the whole site, not just the leaderboard. Each feature prefixes its tables. If I add a contact form later, it gets `contact_` tables in the same database. One D1 database, multiple features.

## Rate limiting in one SQL statement

I did not want to add a separate rate-limiting service for a portfolio game. Instead, the Worker checks the submission rate directly in D1:

```sql
SELECT COUNT(*) FROM leaderboard_scores
WHERE ip_hash = ? AND created_at > datetime('now', '-1 hour')
```

If the count exceeds three, the submission is rejected. That is the entire rate limiter — one query, no external service, no Redis, no middleware.

The IP address is never stored directly. The Worker hashes it on arrival (a one-way hash) and stores only the hash. This is enough for rate limiting but means I cannot look up who submitted a specific score. I wrote more about this approach in [A rate limit in one SQL statement](/blog/a-rate-limit-in-one-sql-statement).

## Anti-cheat checks

The leaderboard is for a browser game, so the scores come from the client. You cannot make a client-side leaderboard tamper-proof. But you can raise the bar high enough that casual cheating is not worth the effort.

The checks:

- **Score floor.** The score must be above 50. This filters out accidental submissions and trivial plays.
- **Name validation.** Two to sixteen characters, letters, numbers and spaces only. A basic profanity filter catches the obvious stuff.
- **One submission per run.** Each run ID can be used exactly once. You cannot replay a good game.
- **Time-score sanity check.** The Worker knows when the run started and when the score was submitted. A score of 10,000 in two seconds is physically impossible given the game mechanics, so it gets rejected.
- **Rate limit.** Three submissions per IP hash per hour.

None of these are bulletproof. Someone who opens DevTools and studies the protocol can probably cheat. But the board has stayed clean so far, and the checks are simple enough that they add no latency.

## The admin panel

The game is on a public site, so I need a way to remove bad scores. The admin panel is at `/admin` — an Astro page with `noindex`, not linked from anywhere on the site.

Authentication is a bearer token: `Authorization: Bearer <ADMIN_TOKEN>`. The token is stored as a Wrangler secret (`npx wrangler secret put ADMIN_TOKEN`), not in the code. The Worker compares it using a constant-time function to prevent timing attacks.

Until the secret is set, the admin routes return 503. Safe by default — there is no "default password" situation.

The admin API has two endpoints: `GET /api/admin/scores` lists recent scores, and `DELETE /api/admin/scores/:id` removes one. The admin page is a simple list with delete buttons. Nothing fancy — it only needs to work for me.

## Local development

`npm run preview:worker` starts the Worker with a local D1 database in `.wrangler/state`. It is a throwaway SQLite file — you can test score submission without touching the production database.

During regular development (`npm run dev`), the Worker does not run. The game and the leaderboard page detect the missing API and hide the leaderboard features gracefully.

## What I learned

**D1 is enough.** For small-to-medium backend needs on a static site, Workers plus D1 handles everything. I do not need a separate database server, a connection pool, or an ORM. It is just SQL.

**Keep the Worker small.** The entire file is about 200 lines. It handles routing, validation, rate limiting, scoring, and admin. If it gets much bigger, I will split it into modules, but right now one file is easy to reason about.

**Security by default.** No admin access until you explicitly set a token. No raw IP storage. Rate limiting that cannot be accidentally turned off. These are small decisions that compound.

**Static-first with a small API is a great architecture.** The site is fast because it is mostly static files. The Worker only handles the interactive parts. The user does not wait for a server to render HTML — they wait for the CDN to serve a file, which is effectively instant.

The leaderboard is a small feature, but it is the kind of feature that makes a portfolio site memorable. Someone plays the game, posts a good score, and comes back to see if they are still on top. That is engagement you do not get from a project list.
