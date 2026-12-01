---
title: 'What I look for in a code review'
emoji: '🔍'
description: 'My checklist for reviewing pull requests — correctness first, then clarity, then style — and how reviews double as mentoring.'
date: 2026-12-04
tags: [engineering, leadership]
draft: true
---

I review a lot of pull requests. Over the last five years — AnitaB.org, GreatLearning, HabitNu — I have developed a consistent order of operations. Here it is, written down so my team (and future teams) know what to expect.

## Three passes, in order

I read every PR three times, each with a different lens.

**Pass 1: Correctness.** Does this code do what the ticket says it should? Are there edge cases it misses? What happens when the input is nil, the network is down, the database is full? I am looking for bugs, race conditions, missing error handling, and logic that does not match the stated requirements. If correctness is wrong, nothing else matters.

**Pass 2: Clarity.** Assuming the code is correct, can someone else understand it in six months? I look at naming (does `processData` tell me anything?), function length (if I have to scroll, it is too long), test names (a failing test should tell me what broke without reading the test body), and whether the abstractions match the domain.

**Pass 3: Style and polish.** Formatting, import order, dead code, unnecessary comments. This is the lowest-priority pass, and honestly, most of it should be automated. If your linter and formatter are configured properly, pass 3 barely exists.

The order matters. I have seen reviewers spend twenty minutes debating variable names while a nil dereference sits two lines above.

## What gets an instant approval

Some PRs do not need three passes. If a PR is small (under ~200 lines of meaningful change), well-scoped (one ticket, one concern), has good test coverage, and comes with a clear description — it gets a quick ✅.

Fast approvals matter more than people think. Every hour a PR sits in review is an hour the developer is context-switching to something else. If the PR is obviously good, say so and merge it.

## Red flags that slow me down

**Large PRs.** A 1,500-line PR is not a code review — it is a reading assignment. I will push back and ask to split it. The exception is a migration or a generated file, where the diff is big but the decision was small.

**Tests that stub everything.** If your test mocks the database, mocks the API, mocks the service, and then asserts that the mock was called with the right arguments — you have tested your mocks, not your code. I want to see real records, real data flow, real assertions on state. Stub only at the true external boundary (a third-party API, an AWS service), and even then, verify the inputs against real data.

**Silent behaviour changes.** If a PR changes how something works but adds no test and no comment explaining why, I will ask. Not to be difficult — because the next developer will have the same question and nobody will be around to answer it.

**Error swallowing.** Empty `catch` blocks, ignored return values, `rescue => nil`. These are time bombs. Either handle the error or let it propagate. Silencing it means the next failure will be invisible.

## How I leave comments

**Questions over commands.** "What happens if `user` is nil here?" lands better than "Fix this." The question invites the developer to think; the command invites them to comply. The first one teaches, the second one doesn't.

**Severity prefixes.** I tag every comment:
- `blocking:` — this must change before I approve.
- `question:` — I genuinely do not understand, please explain.
- `nit:` — take it or leave it, I will approve either way.
- `thought:` — not for this PR, but worth considering later.

This saves a lot of back-and-forth. Without prefixes, every comment feels like a blocker.

**Say what is good.** If a function is well-named, a test is thorough, or an edge case is handled cleanly — say so. Positive reinforcement is underrated in code reviews. People repeat what gets praised.

## Reviews as mentoring

For junior developers, code reviews are the single best learning tool. Better than docs, better than pairing, better than courses. A review comment on their own code, in context, sticks in a way that a generic tutorial never will.

When I review a junior's PR, I leave more `thought:` comments than usual. I link to prior PRs that solved a similar problem. I explain _why_ the pattern matters, not just _what_ to change. The goal is not to get this PR merged — it is to make the next PR better.

For the first few PRs from a new team member, I pair-review: we sit together (or screen-share), I walk through my thought process out loud, and they ask questions in real time. After a few of these, the async reviews are much smoother because they already know the bar.

## Automate the boring parts

If you are arguing about formatting in code reviews, you do not have a linter configured. Set up Prettier, ESLint, Rubocop — whatever your stack needs — and run it in CI. Humans should never spend review time on semicolons.

A few things we automate:
- **Formatting and linting** in CI — the PR cannot merge if it fails.
- **PR templates** that prompt for context, testing notes, and screenshots.
- **Size warnings** — a bot comment when a PR exceeds 500 lines.
- **Type checking** — `tsc` or `astro check` in CI catches a whole class of issues before a human looks.

The more you automate, the more your reviews focus on the interesting stuff: logic, architecture, and the decisions the code embodies.

## The one rule

Be kind. The person on the other side wrote this code in good faith, probably under time pressure, probably while juggling other work. Review the code, not the coder. If you would not say it face-to-face, do not write it in a review comment.

A team that dreads code reviews is a team that stops asking for feedback. A team that welcomes them is a team that gets better every week.
