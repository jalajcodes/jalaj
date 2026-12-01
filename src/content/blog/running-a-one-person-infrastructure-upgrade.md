---
title: 'Running a one-person infrastructure upgrade'
emoji: '🏗️'
description: 'How I moved critical APIs from Ruby to Node, took page speed from 50 to 95+, and kept millions of users online during the switch.'
date: 2026-12-06
tags: [engineering, ruby, node, performance]
draft: true
---

At GreatLearning (part of Byju's), I moved critical APIs from Ruby to Node, took page speed from 50 to 95+, and added Google sign-up across the platform — while millions of users hit these pages every month. Here is how I approached it, what broke, and what I learned about doing large infrastructure work as a single owner.

## The starting point

GreatLearning had a Ruby backend serving React frontends. The key landing pages — course listings, sign-up flows, payment callbacks — were slow. Lighthouse scores hovered around 50. Customer support escalations were rising because pages took forever to load and sign-up flows had friction. The team had Node expertise from the frontend side, but the backend was all Ruby.

The mandate was straightforward: make it faster, make sign-up easier, reduce support tickets.

## Why Ruby to Node

This was not a language war. The reasons were specific to our situation:

- The frontend team already wrote TypeScript daily. Shared types across the frontend and backend eliminated an entire class of bugs.
- Node's async I/O model was a better fit for our workload — most of our API time was spent waiting on database queries and third-party calls, not crunching data.
- Hiring was easier. We had more candidates comfortable with Node than Ruby in our market.

Not everything moved. Internal admin tools, batch jobs, and anything that was stable and low-traffic stayed on Ruby. The rule was: if it is on a revenue-critical path and it is slow, it moves.

## The migration strategy

We used the strangler fig pattern. The new Node service sat behind the same URLs as the old Ruby service. A reverse proxy routed traffic between them.

The key was feature flags per route, not per service. I could switch `/api/courses` to Node while keeping `/api/payments` on Ruby. If the Node handler had a bug, I flipped the flag and traffic went back to Ruby in seconds. No deploy, no rollback procedure — just a flag.

Before going live, we ran shadow traffic: both services handled every request, but only one responded to the user. The other's response was logged and compared. This caught dozens of edge cases — different date formatting, different null handling, different sort orders — that would have been bugs in production.

## Page speed: 50 to 95+

The API migration was half the story. The other half was frontend performance.

I audited the landing pages and found the usual suspects: render-blocking scripts loaded before any content appeared, unoptimised images served at full resolution regardless of screen size, layout shifts from web fonts loading late, and API responses that took 2-3 seconds because they fetched too much data.

The fixes, in order of impact:

1. **Critical CSS inlining.** Extracted the above-the-fold styles and inlined them in the HTML. The rest loaded async. This alone moved LCP by over a second.
2. **Image lazy-loading and responsive sizes.** Served WebP with proper `srcset` and `sizes`. Images that were below the fold loaded only when the user scrolled.
3. **API response trimming.** The course listing API returned 40 fields per course. The page used 8. I created a lightweight endpoint that returned only what the page needed.
4. **Code splitting.** The JavaScript bundle was a single 800KB file. I split it by route so each page loaded only its own code.

Core Web Vitals — LCP, FID (later INP), CLS — were the scorecard. Each fix moved a specific metric. After all four, Lighthouse scores on the key pages were 95+.

## Google sign-up at scale

Adding Google OAuth sounds simple until you try it across multiple applications with different auth stacks.

Each application had its own user table, its own session mechanism, and its own idea of what a "user" was. Google sign-up had to work across all of them: one Google account, one user identity, access to everything.

The tricky cases: a user signs up with Google but already has an account with the same email (account linking). A user signs up on mobile and the OAuth redirect needs to deep-link back into the app. A user signs up during checkout and their cart needs to survive the redirect.

We got to 75% sign-up conversion — meaning 75% of users who started the sign-up flow completed it — and 15,000 new users a month through the Google path alone.

## The audit tool

Support escalations were the third problem. Tickets came in, got assigned, got worked on, sometimes got lost. There was no single view of "how many escalations are open, who owns them, how long have they been waiting."

I built an internal tool from scratch. Elasticsearch for search and aggregation — you could find every escalation from a specific course, a specific date range, a specific support agent. BullMQ for async processing — when a ticket was updated in the support system, a job queued the update into our tool.

The tool tracked every escalation from creation to resolution. Managers could see bottlenecks. Agents could see their queue. The 33% reduction in escalations came partly from faster page speeds (fewer complaints) and partly from better visibility (problems got fixed before they festered).

## "One person" does not mean "no help"

I want to be clear about what "one-person infrastructure upgrade" means. It does not mean I did everything alone with no support. It means one person owned the plan, the prioritisation, the migration strategy, and the rollback procedures. Other people reviewed my PRs, tested the changes, flagged issues, and covered on-call when I was deep in the migration.

The difference between ownership and heroics: ownership means you have a plan for when things go wrong. Heroics means you are the plan.

Risk management was the job:
- Small batches. One route at a time, one page at a time.
- Automated rollback. Feature flags, not code reverts.
- Monitoring dashboards. Error rates, latency percentiles, and business metrics (sign-ups per hour) on a single screen.

## What I learned

**Measure before you move.** The page-speed wins came from the audit, not from the rewrite. If I had just moved Ruby to Node without fixing the frontend, the pages would still have been slow — just slow in a different language.

**Migrate the riskiest path first.** It is tempting to start with the easy, low-traffic endpoint to build confidence. But the riskiest path is where you learn the most about the differences between the old and new systems. Get it done early, when you have the most energy and attention.

**Document every decision.** Future-you is your most important teammate. I kept a running doc of every migration decision, every flag name, every rollback procedure. Six months later, when someone asked "why did we keep this endpoint on Ruby?", the answer was in the doc.
