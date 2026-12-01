---
title: "Five years of shipping: what I'd tell myself on day one"
emoji: '📝'
description: 'Lessons from AnitaB.org to GreatLearning to HabitNu — on code, teams, career and the things nobody tells you at the start.'
date: 2026-12-14
tags: [career, meta]
draft: true
---

Five years ago I pushed my first real commit to a codebase I did not write, at a company I had just joined, with no idea what I was doing. Since then I have worked at three companies, gone from individual contributor to lead, shipped to millions of users, and learned most of what I know the hard way. Here is what I would tell the version of me who was just starting.

## AnitaB.org: the foundation

My first role was contributing to open source at AnitaB.org. It was remote, mission-driven, and low-pressure in the best way. Nobody was going to get paged if I merged a bad PR.

What I learned there was not React or Node — it was how to work. How to read a codebase someone else wrote and find your way around. How to write a commit message that explains the why, not just the what. How to communicate asynchronously with people in different time zones. How to ship when nobody is standing over your shoulder.

**What I would tell myself:** your first job shapes your habits more than your skills. The technical knowledge will be outdated in two years. The habits — writing clear PRs, testing your assumptions, asking before you assume — stick for a career.

## GreatLearning: scale and stakes

Then I joined GreatLearning, part of Byju's. Millions of monthly users. Revenue-critical systems. If the sign-up flow broke on a Friday evening, someone's weekend was ruined.

The jump in stakes taught me things that tutorials and side projects never could. I learned that performance is a feature, not a polish step — taking page speed from 50 to 95+ directly moved sign-up numbers. I learned that the boring infrastructure work (the audit tool, the API migration, the Elasticsearch cluster) matters more than the flashy feature. I learned that monitoring is not optional — it is the difference between finding a bug in the logs and finding it in a customer complaint.

I moved critical APIs from Ruby to Node, added Google sign-up across multiple applications, and built an internal tool that tracked every support escalation from ticket to resolution. The escalations dropped by a third.

**What I would tell myself:** say yes to the unglamorous work. The migration nobody wants to do, the tool that only the support team will use, the performance audit on a page nobody owns — that is where you learn the most, and it is the work that gets you promoted.

## HabitNu: leading

At HabitNu I became a lead. The shift was jarring. Your job is no longer to write the best code. It is to make the team write better code. The PR you review matters more than the PR you write. The architecture decision you make on a whiteboard matters more than the implementation.

I built an agent-assisted software delivery flow on Amazon Bedrock AgentCore, integrated Bluetooth and Wi-Fi smart scales, shipped an AI meal planner, set up AWS infrastructure with Terraform, and introduced error tracking and structured logging across the stack. But the work I am most proud of is less visible: hiring the right people, setting up code review practices, writing the onboarding docs that made the next hire productive in a week instead of a month.

**What I would tell myself:** delegate the work you are good at, not the work you do not want to do. If you keep the interesting problems for yourself, your team never grows. Give away your best work and find new problems.

## On code

**Write less, delete more.** Every line of code is a liability. It has to be read, tested, maintained and eventually replaced. The best solution is often the one that removes code instead of adding it.

**Tests are not a tax.** They are documentation that runs. When I look at unfamiliar code, I read the tests first. When I am debugging, the test suite tells me what should be true. The tests I skipped early in my career cost me more time than they would have taken to write.

**Solve it at the right level.** Before writing code, ask whether the problem can be solved with configuration, a feature flag, or a process change. The code you do not write has zero bugs.

## On teams

**Code reviews are mentoring.** A junior developer learns more from a thoughtful review comment than from a conference talk. Ask questions instead of making demands. "What happens if this is nil?" teaches more than "Fix this."

**Document decisions, not just code.** An architecture decision record takes ten minutes to write and saves ten hours of "why did we do it this way?" conversations six months later. The code tells you what. The ADR tells you why.

**Psychological safety is not a buzzword.** It is whether your newest team member feels safe saying "I do not understand this" in a meeting. If they do not, they will nod along and ship something wrong. Build the environment where questions are welcome.

## On career

**Your portfolio is your story.** It is not a list of technologies you have used. It is the story of what you shipped and what changed because of it. "I used React" means nothing. "I added Google sign-up and sign-ups went up 75%" means everything.

**Remote work is a skill.** It requires deliberate over-communication, clear writing, and the discipline to manage your own energy. It is not "working from home" — it is a different way of working that you have to learn.

**Look before you need to.** The best time to look for a job is when you do not need one. You negotiate better, you interview calmer, and you pick the role instead of the role picking you. But the second-best time is now.

## The things nobody tells you

Imposter syndrome does not go away. I have been doing this for five years, I lead a team, and I still sometimes feel like I am faking it. The difference is I have learned to build despite the feeling, not wait for it to pass.

The senior engineer you admire also Googles basic things. They just Google faster because they know what to search for.

Burnout is not a badge of honour. I burned out once, badly, and it took months to recover. Rest is not weakness — it is strategy. The best code I have ever written came after a weekend where I did not think about code at all.

Five years is both a long time and no time at all. I have learned enough to know how much I do not know. And I am still shipping, still learning, still writing about it.

If any of this resonated, I am looking for a full-time remote lead role. The details are on my [About page](/about#contact).
