---
title: 'Building a portfolio that gets you hired'
emoji: '💼'
description: 'How I designed my developer portfolio around one goal — landing a lead engineering role — with case studies, structured data, flow diagrams and enough whimsy to be memorable.'
date: 2026-12-01
tags: [meta, career, astro]
---

Most developer portfolios are project lists. Mine was too, until I rebuilt it with a single goal: get hired as a lead engineer. Here is what I changed and why.

## Start with what a hiring manager needs

A hiring manager scanning your site has three questions: _What can this person do? Is there proof? How do I reach them?_ Everything on the page should answer one of those, fast.

I restructured the home page around:

1. **A hero that states the role.** Not "fullstack developer" — _Lead Software Development Engineer_. The eyebrow text, the intro paragraph and the buttons all say what I do and what I am looking for.
2. **Proof numbers.** A `<dl>` grid with hard numbers: years of experience, users reached, conversion rates, delivery speed. Numbers stick in memory better than adjectives.
3. **Case studies, not project cards.** Each one follows Problem → What I did → Result, with highlight badges and an inline SVG flow diagram. A recruiter skimming gets the shape of the work without reading a paragraph.
4. **A contact section that is always one click away.** "Get in touch" in the header, the hero and the footer. The email is obfuscated — `[at]` in the markup, assembled into a real address only when you click "Copy email" — so it does not get scraped.

## Structured data for machines

The resume page carries JSON-LD (`Person` with `hasOccupation`, `worksFor`, `alumniOf`, `knowsAbout`, `seeks`) so Google understands the page even if it never shows a rich result. The home page has `Person` and `WebSite` structured data, and every blog post has `BlogPosting` with breadcrumbs.

The PDF resume is generated from the same data source (`src/data/resume.ts`) by a headless Chrome script, so the page and the PDF never drift apart. It is single-column, plain text, with no tables or graphics — optimised for applicant tracking systems.

## Flow diagrams in pure SVG

Each case study has an inline SVG diagram — the agent delivery pipeline, the Bluetooth scale-to-metrics flow, the AI meal planner, a before/after speed comparison. They are a single Astro component (`WorkDiagram.astro`) that picks the diagram by a `type` prop, uses the site's CSS colour tokens (`fill-brand`, `stroke-line`, `fill-muted`), and scales to any width because they are vector.

No charting library, no images, no build step. Just `<svg>` with Tailwind classes.

## The whimsy budget

A portfolio is a first impression, and first impressions are emotional. I added:

- **Shoot the page** — an Asteroids-style game where your bullets destroy the page's own text. It has a leaderboard backed by Cloudflare D1, synthesised sound effects (Web Audio, no audio files), and on-screen controls for touch. The code is `src/scripts/asteroids.ts`, loaded only when you start it.
- **A Konami code** that triggers a screen effect.
- **Disco mode** — flip the theme switch five times quickly and the page starts rotating hues.
- **Squishy letters** that react to your cursor.
- **A circular theme transition** using the View Transitions API.

Each of these is hidden behind a deliberate action. None of them gets in the way of the hire-me content. The rule: whimsy should reward curiosity, not punish skimming.

## Security headers

`public/_headers` sets a strict Content-Security-Policy (self-only origins, `unsafe-inline` for Astro's scripts, `wasm-unsafe-eval` for Pagefind search), plus `X-Content-Type-Options`, `X-Frame-Options DENY`, HSTS and a restrictive Permissions-Policy. The Worker adds `x-content-type-options: nosniff` to API responses too.

This is a portfolio site, not a bank, but security headers are free and they signal that you care about the details.

## What I would do differently

- **Add analytics earlier.** I have no idea how many people visited the old site. Cloudflare Web Analytics is free and cookie-free — I should have added it on day one.
- **Write the case studies first.** I wrote the code, then retrofitted the copy. Writing the story first would have shaped the data model and the layout from the start.
- **Test the OG card on every platform.** LinkedIn, Twitter/X, Slack and iMessage all crop differently. I regenerated the card late and missed a deploy because of a Prettier formatting issue on `package.json`.

## The stack

- [Astro](https://astro.build) 7 with content collections and the Fonts API
- [Tailwind CSS](https://tailwindcss.com) v4
- Cloudflare Workers (static assets + a small Worker for `/api/*`)
- Cloudflare D1 for the leaderboard
- [Pagefind](https://pagefind.app) for search
- [Expressive Code](https://expressive-code.com) for code blocks
- GitHub Actions for CI/CD

The source is public at [github.com/jalajcodes/jalaj](https://github.com/jalajcodes/jalaj). If you are building your own portfolio and have questions, reach out — I am happy to help.
