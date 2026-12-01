---
title: 'The parts of my portfolio no recruiter will see'
emoji: '🎮'
description: 'The hidden whimsy in jalaj.fyi — a Konami code, disco mode, an Asteroids game that eats the page, and letters that squish when you touch them.'
date: 2026-12-13
tags: [meta, ux, fun]
draft: true
---

A portfolio is a first impression. First impressions are emotional. The hire-me content on jalaj.fyi is front and centre — case studies, proof numbers, a resume page, a clear call to action. But underneath all of that, there is a layer of hidden whimsy that most visitors will never find. Here is what is in there and why.

## The rule

Whimsy should reward curiosity, not punish skimming. None of the hidden features interfere with the main purpose of the site. A recruiter who spends thirty seconds scanning the page gets the professional pitch. Someone who sticks around and pokes at things gets a surprise.

## Shoot the page

There is a button in the footer of every page: "Blast this page." Click it, and the page becomes an Asteroids-style game. Your ship flies over the actual page content, and your bullets destroy the words and letters. Fly off the top or bottom edge and the page scrolls. The text breaks apart into individual characters that tumble and fade.

Controls are arrow keys or WASD to fly, Space to fire, M to mute, Esc to exit. On touch screens, there are on-screen buttons.

The sound effects are synthesised with the Web Audio API — oscillators and envelopes, no audio files. The laser is a descending sawtooth wave. The explosion is filtered noise. The thrust is a low rumble. It sounds like an arcade game from 1980, which is exactly the point.

The game tracks your score. Destroy a letter, get a point. If you score above 50, you get the option to post your name to a leaderboard backed by Cloudflare D1. The top scores show on a dedicated `/leaderboard` page with medals for the top three and tabs for all-time and this-week views.

The whole thing — ship physics, collision detection, text parsing, sound synthesis — is in `src/scripts/asteroids.ts`. It is loaded only when you start the game, not on every page load. When you exit, the page reloads to put everything back. No DOM surgery needed.

There is also a shortcut: on any page, just type the word `shoot` on your keyboard. The game starts.

## Disco mode

Flip the theme switch five times in quick succession. On the fifth click, the page starts rotating hues — a CSS animation on `html.disco` that cycles through the entire colour spectrum.

This was surprisingly hard to build. The theme switch uses the View Transitions API, which creates a smooth circular transition between light and dark mode. But during that transition, clicks are consumed by the transition layer. Clicking five times quickly meant some clicks landed on the transitioning overlay and were lost.

The fix was a document-level click listener that checks the click position against the toggle's bounding box, with a `switching` flag that prevents the View Transition from eating the interaction. I wrote about the transition itself in [A circular theme switch with the View Transitions API](/blog/a-circular-theme-switch-with-view-transitions).

## The Konami code

↑ ↑ ↓ ↓ ← → ← → B A — the classic cheat code from Contra, 1988. Type it on any page and something happens. I will not spoil exactly what, because finding it is the point. It is implemented as a keydown listener that tracks the sequence and resets if you get a key wrong.

## Squishy letters

The `<Chars>` component splits text into individual `<span>` elements. When you move your cursor across them, each letter scales down slightly and springs back — a CSS transition on `transform`, no JavaScript animation loop. It is a subtle effect. Most people notice it subconsciously: the headings feel alive, but they cannot quite say why.

On touch screens, this is disabled. Pointer hover effects do not make sense when there is no pointer.

The nav links have a related effect: when you hover over them, the letters briefly scramble through random glyphs before settling on the real text. It is a tiny bit of chaos that makes the navigation feel playful.

## The circular theme transition

Click the theme toggle and a circle grows outward from your click position, revealing the new theme underneath. It is built on the View Transitions API with a `clip-path` animation. Browsers that do not support View Transitions get an instant switch — no broken experience.

This one is visible to everyone, not hidden. But the implementation is tricky enough that I wrote a [separate post about it](/blog/a-circular-theme-switch-with-view-transitions).

## The cursor glow

Move your mouse around the page and a soft green glow follows the cursor. It is a radial gradient on a pseudo-element, positioned with CSS custom properties that update from a mousemove listener. The effect is turned off on touch screens and when `prefers-reduced-motion` is set.

The skills section on the About page has a more pronounced version: the skill labels light up as the glow passes over them, like a flashlight sweeping across a wall.

## The "Psst" hint

After fifty seconds on any page, a one-time tooltip appears near the footer: "Psst — try shooting the page." It is shown once per session using sessionStorage. Just enough to surface the game for people who would never notice the footer button.

If you have already played the game in this session, the hint does not appear. No nagging.

## Sound effects

Sound is on by default. A toggle in the footer lets you turn it off, and the choice is remembered in localStorage. The sounds are:

- **Theme switch:** a soft click.
- **Game sounds:** laser, explosion, thrust, game-over jingle — all synthesised.
- **Score submission:** a little chime when your score posts to the leaderboard.

All of it is Web Audio API. No audio files are loaded. The synthesis code is in `src/scripts/sfx.ts`.

## Why any of this matters

A portfolio covered in projects and case studies proves you can build software. The hidden features prove something different: you care about craft. You think about how things feel, not just whether they work. You can build a physics engine, a sound synthesiser and a database-backed leaderboard for fun.

It is also a conversation starter. In every interview where someone has actually visited my site, the game comes up. That is an opening I would not get from a project list.

The hidden stuff is not the reason someone hires you. But it might be the reason they remember you at the end of a day spent reviewing ten identical portfolios.
