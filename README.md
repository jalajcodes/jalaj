# jalaj.fyi

[![Deploy](https://github.com/jalajcodes/jalaj/actions/workflows/deploy.yml/badge.svg?branch=main)](https://github.com/jalajcodes/jalaj/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

The personal site and portfolio of Jalaj Gupta, Lead Software Development Engineer from Bengaluru, India. Live at **[jalaj.fyi](https://jalaj.fyi)**.

Built with [Astro](https://astro.build), [Tailwind CSS](https://tailwindcss.com) v4 and Markdown content collections. Search is [Pagefind](https://pagefind.app). The site also includes [Tokyo Bay Nights](https://jalaj.fyi/tokyo-bay-nights/), an open-world driving game made with [Three.js](https://threejs.org) and [Rapier](https://rapier.rs). It is all hosted on Cloudflare Workers (static assets) and deployed from GitHub Actions.

## Tokyo Bay Nights

[![A red sports car on a wet Tokyo street at night, with the title Tokyo Bay Nights](public/tokyo-bay-nights.jpg)](https://jalaj.fyi/tokyo-bay-nights/)

An open-world game of cars, motorbikes and boats, set in an invented Tokyo bayside city. **[Play it in your browser](https://jalaj.fyi/tokyo-bay-nights/)**; there is nothing to install.

- **To do:** twelve story jobs, taxi fares, races on three tracks, boats, drifting, train rides, ten cars and bikes to buy and tune, a ramen shop, an arcade machine to play, photo mode and 30 hidden daruma.
- **Controls:** WASD to move and drive, F to get in or out, Space to jump or brake, E for jobs and shops, Esc to pause and see the rest. Gamepads work too, and phones get a stick, pedals and buttons, and you drag the view to look around.
- **How it is made:** Three.js with its WebGPU renderer (WebGL 2 where WebGPU is missing) and Rapier physics in WebAssembly. The city, cars, people, music and sound are all generated in code, with no model or audio files.
- **Where it lives:** the code is in `src/games/tokyo-bay-nights/` and the page is `src/pages/tokyo-bay-nights.astro`. In `npm run dev`, `window.game` is there for debugging.

The story behind it is in [this post](https://jalaj.fyi/blog/an-open-world-driving-game-in-a-browser-tab/).

## What's in it

- **Pages:** home (with case studies and flow diagrams), projects, about, resume, writing (with tags and RSS), search, leaderboard and a 404.
- **Writing:** Markdown posts with reading time, tags, previous/next links and a reading-progress bar. Code blocks use [Expressive Code](https://expressive-code.com) (themes that follow the light/dark switch, a copy button, line highlighting and frames).
- **Search:** Pagefind runs in the visitor's browser and indexes the posts plus the Projects and About pages. It only exists on the built site, not in `npm run dev`.
- **Whimsy:**
  - a `JJ` hexagon intro that plays once per browser session
  - letters that squish as you move the cursor across them
  - a cursor-reactive skills field and a soft glow that trails the pointer
  - a circular theme-switch transition (View Transitions API) and native page transitions
  - **Shoot the page:** the footer button (on every page) or typing the word `shoot` starts an Asteroids-style game where your bullets destroy the page's own words and letters. Fly off the top or bottom edge and the page scrolls. Arrow keys or WASD to fly, Space to fire, M to mute, Esc to exit, with on-screen buttons on touch screens. Sound is synthesised with the Web Audio API (no audio files) and the mute choice is remembered. The code is `src/scripts/asteroids.ts`, loaded only when you start it, and exiting reloads the page to put everything back.
- **Leaderboard:** after a game of Shoot the page, a score above 50 can be posted under a name. The top scores show under the "Game over" panel and on `/leaderboard`. Lap times for the three tracks in Tokyo Bay Nights have their own tab there. Both live in a Cloudflare D1 database behind a small Worker (`worker/index.ts`) that only answers `/api/*`; every other request is a plain static file.
- **Theme:** dark by default, with a light mode. A saved choice wins. There is no flash on load.
- **Accessibility and motion:** all animation respects `prefers-reduced-motion`, and the pointer effects are skipped on touch screens.
- **Links:** external links open in a new tab.
- **SEO:** a canonical URL, Open Graph and Twitter tags and a 1200×630 social card on every page. The site-wide card is `public/og.png` (made from `scripts/og.html`), and every post gets its own card, drawn at build time by [astro-og-canvas](https://github.com/delucis/astro-og-canvas) (`src/pages/og/[...route].ts`). Home and About carry `Person`/`WebSite` structured data, and posts carry `BlogPosting` and breadcrumbs. There is also a sitemap, `robots.txt`, and `noindex` on the search and 404 pages.

## Develop

Requires **Node 22.23.4 or newer** (Astro 7).

```bash
npm install
npm run dev       # http://localhost:4321
npm run build     # build to dist/, then index search with Pagefind
npm run preview   # serve the built site (search works here)
npm run deploy    # build and deploy with Wrangler (needs `wrangler login`)
npm run preview:worker  # build, then run the site with the scores API on a local test database
npm run format    # format the code with Prettier (CI runs `npm run format:check`)
```

To type-check the project: `npx astro check`.

If code blocks look unstyled after changing the Expressive Code settings in `astro.config.mjs`, delete `node_modules/.astro` and rebuild. A stale build cache can leave pages pointing at a stylesheet name that no longer exists. A fresh build, like CI, is not affected.

## Security headers

`public/_headers` sets a Content-Security-Policy, `X-Content-Type-Options`, frame, referrer, permissions and HSTS headers on every file. The CSP allows only this site's own scripts, styles, fonts, images and `fetch` calls (plus inline scripts, which Astro and the theme switch need, WebAssembly for search and the game's physics, and the Cloudflare Web Analytics beacon from `static.cloudflareinsights.com`, which reports to `cloudflareinsights.com`). The beacon is only in built pages and sets no cookies. If you add anything from another domain (analytics, an embed), add its origin to the matching directive there.

## Tooling

- **Prettier** with `prettier-plugin-astro` and `prettier-plugin-tailwindcss` (which sorts Tailwind classes). The config is `.prettierrc.json`. Markdown and MDX posts are left as written.
- **MDX** (`@astrojs/mdx`) for posts that need components.
- **Fonts** use Astro's built-in Fonts API with the installed Fontsource files, so Astro writes the `@font-face` rules, preloads the files and generates metric-matched fallbacks.

## Content

| What | Where |
| --- | --- |
| Posts | `src/content/blog/*.md` or `*.mdx` with `title`, `description`, `date`, optional `emoji`, `tags` and `draft` (drafts show in `npm run dev` only). MDX posts can use components such as `<Callout type="warning" title="Heads up">…</Callout>` (`src/components/Callout.astro`) |
| Projects | `src/data/projects.ts` (set `featured: true` to show one on the home page) |
| Socials, skills, nav | `src/data/site.ts` |
| Resume (page, structured data and the PDF) | `src/data/resume.ts`, then `npm run resume:pdf` rewrites `public/Jalaj-Gupta-Resume.pdf` (single column, plain text, for applicant tracking systems; needs Chrome) |
| Theme colours and effects | `src/styles/global.css` |
| Fonts (Astro's Fonts API: preloads, fallbacks, `font-display`) | `fonts` in `astro.config.mjs` |

A post's `date` is shown as written, so set it to when you actually published it.

## Project structure

```text
src/
  components/   Header, Footer, Chars (squishy text), Preloader, Blob, ...
  content/blog/ Markdown posts
  data/         site and projects data
  games/        Tokyo Bay Nights
  layouts/      Base.astro (head, theme script, shared scripts)
  pages/        index, projects, search, tokyo-bay-nights, 404, blog/, tags/, rss.xml
  styles/       global.css (Tailwind v4 theme tokens, keyframes)
public/         favicon.svg, favicon.png, apple-touch-icon.png
wrangler.jsonc  Worker config and the jalaj.fyi custom domains
.github/        CI/deploy workflow and Dependabot
```

## Deploy

`.github/workflows/deploy.yml` builds and type-checks on every push and pull request. A push to `main` also deploys to Cloudflare Workers with Wrangler. It needs two repository secrets:

- `CLOUDFLARE_API_TOKEN`: an account API token made from the "Edit Cloudflare Workers" template
- `CLOUDFLARE_ACCOUNT_ID`

`wrangler.jsonc` attaches `jalaj.fyi` and `www.jalaj.fyi` as custom domains. Dependabot opens grouped updates for npm and GitHub Actions once a month.

## Leaderboard (D1 and the scores API)

The Worker in `worker/index.ts` handles `GET /api/scores` (top 20), `POST /api/scores/start` (a game begins and gets an id) and `POST /api/scores` (post a score). It creates its own tables on the first request.

`worker/laps.ts` does the same for Tokyo Bay Nights lap times: `GET /api/laps?track=neon` (each name's fastest lap on a track, top 20), `POST /api/laps/start` (a race begins) `POST /api/laps` (post a lap with a recording of its path) and `GET /api/laps/:id/ghost` (the recording, for shadow races). The tracks are in `src/games/tokyo-bay-nights/tracks.ts` and the recording format is in `src/games/tokyo-bay-nights/tape.ts`, and the game and the Worker share both. What both Worker files share is in `worker/shared.ts`.

- **What is stored:** the chosen name, the score or lap time, car and recorded path, the date, and a one-way hash of the IP address that is used only for rate limiting. Nothing else.
- **Checks:** a score must be above 50, a name is 2 to 16 letters, numbers or spaces without profanity, each game id can be used once, the score has to fit the time played, and each address is limited to 3 posts an hour. A lap must be 38 seconds or more, cannot be longer than the time since its race began, needs a recording that covers the loop from line to line at a possible speed (up to three minutes; slower laps go without one), and is limited to 20 posts an hour. Scores come from the visitor's browser, so these checks raise the bar but cannot make the board tamper-proof.
- **The database:** one shared D1 database, `jalaj-fyi` (APAC), bound as `DB` in `wrangler.jsonc`. It is meant for more than the leaderboard, so each feature prefixes its tables; the leaderboard uses `leaderboard_scores` and `leaderboard_runs`, and the lap times use `tokyo_laps`, `tokyo_runs` and `tokyo_ghosts` (recordings, kept only for each name's fastest lap). It was created with `npx wrangler d1 create jalaj-fyi --location apac`.
- **Local testing:** `npm run preview:worker` uses a throwaway local database in `.wrangler/state`.
- **Admin:** `/admin` (not linked, `noindex`) lists recent scores and lap times and deletes them. It talks to `/api/admin/*`, which answers only with `Authorization: Bearer <ADMIN_TOKEN>`. Turn it on once with `npx wrangler secret put ADMIN_TOKEN` (pick a long random value); until then the routes return 503.
- **Removing a score:** `npx wrangler d1 execute jalaj-fyi --remote --command "DELETE FROM leaderboard_scores WHERE name = 'SomeName'"` (or `tokyo_laps`).
- **With `npm run dev`:** `/api` is passed to port 8787, so keep `npm run preview:worker` running in a second terminal to use the leaderboard. Without it, the game says high scores aren't available.

## History

This site started on Gatsby. The old version is preserved on the [`gatsby-legacy`](https://github.com/jalajcodes/jalaj/tree/gatsby-legacy) branch.

## License

MIT
