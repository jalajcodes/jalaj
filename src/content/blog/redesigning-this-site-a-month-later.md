---
title: 'Redesigning this site a month after I rebuilt it'
emoji: '🎨'
description: 'Bigger type, one page fewer and a game ship in the hero: what changed in the redesign, what I took back out, and the small bugs worth writing down.'
date: 2026-12-27
tags: [meta, css, astro, ux]
---

I [moved this site to Astro](/blog/from-gatsby-to-astro-and-cloudflare) in November. A month later I have redesigned it. The stack is the same. The home page, the projects page and the resume are new, and the About page is gone.

I looked at each version in the browser and changed what felt wrong. Most of what follows came out of those rounds.

## What is new

- **Big type.** My name fills the top of the home page, one half solid and one half outlined. The other main pages open the same way.
- **Numbered sections.** The home page now reads in order: about, work, side projects, writing, what I bring, toolkit, contact.
- **Two fonts with two jobs.** Headings are in Righteous, which this site already used. The accents are in Instrument Serif, always italic.

I tried dropping Righteous for a plain bold sans. It looked tidy, and it stopped looking like my site. The rounded letters came back and the italic stayed.

## The ship is the button

There is a game hidden in this site where you [shoot the page to pieces](/blog/the-parts-of-my-portfolio-no-recruiter-will-see). It used to start from a link. Now its ship is parked in the hero, turning to face your cursor.

In the first version, clicking it started the game with a second ship while the first one sat there watching. Now the game reads the position, angle and size of the one you clicked, hides it, and flies its own copy from the same spot to the middle of the screen. It takes 0.9 seconds and looks like one object.

The score, lives and controls also moved into a single bar at the bottom. They were easy to miss before.

## One project is not a job title

The old hero said I build AI agents that take work from ticket to production. The flow I built stops at the pull request for now, so that was a stretch. It is also only one thing I worked on, and the same line had spread to the resume, the search description and the share image. Anyone skimming would have thought it was all I do.

The hero now says I build web and mobile apps, and the systems behind them. The agent work is still there, as one case study among four.

If you have a portfolio, read only its headlines and ask whether they describe you or your latest project.

## Deleting the About page

Once the home page had a proper About section, the separate page mostly repeated it. What was left was my email and a bit of history, so both moved to the home page.

Old links still had to work, including ones to `/about#contact`. The redirect is two lines:

```text
/about / 301
/about/ / 301
```

The useful detail is what is missing. The target has no `#`, so the browser keeps the one from the original link, and `/about#contact` lands on `/#contact`. If I had redirected to `/#about`, every contact link would have ended up in the wrong section.

## Small bugs worth writing down

**The header that moved on hover.** The menu labels scramble through random characters when you point at them. In a proportional font, every random character has a different width, so the whole header shuffled. The labels have to be monospace.

**The prompt that slid sideways.** The hero has a `whoami` line that types out short descriptions. It was right-aligned, so each new letter pushed the start of the line to the left. In a monospace font the fix is to reserve room for the longest one:

```js
const roleWidth = Math.max(...ROLES.map((r) => r.length)) + 2
// style={`min-width:${roleWidth}ch`}
```

**The black borders on paper.** Printing the resume from the dark theme gave white pages with black margins. The print styles set a white background, but Chrome was painting the page margins from `color-scheme`, which was still dark. It needed one more line in the print styles:

```css
color-scheme: light;
```

**The long scroll.** With smooth scrolling on, following a contact link from another page scrolled through the entire home page to get there. Smooth scrolling now switches on only after the page has loaded, so links from elsewhere jump straight to the right place.

## What I gave up

The old About page had a wall of tools that swelled as your cursor came near. I wrote about it last month as something worth keeping. It went with the page, and a plain scrolling list does that job now.

Most of the work after the first draft was taking things out: a page, a font, a glow around my email address, a claim that was too big. The site says less than it did a month ago, and what it says is closer to true.
