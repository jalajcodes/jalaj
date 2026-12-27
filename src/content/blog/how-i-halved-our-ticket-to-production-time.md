---
title: 'How I halved our ticket-to-production time'
emoji: '⚡'
description: 'The process changes behind our agent-assisted delivery flow: what was slow, how we measured it, and what the team looks like now.'
date: 2026-12-03
tags: [engineering, process, ai]
---

Before the agent flow, a ticket at HabitNu took about four days to reach production. After, it takes about two. Here is what was actually slow, how we measured it, and what changed. This is the process story, not the [technical architecture](/blog/agent-assisted-sdlc-on-bedrock-agentcore).

## What "slow" looked like

Our old flow was textbook: pick up a ticket, create a branch, write the code, open a PR, wait for review, fix review comments, merge to develop, promote to UAT, test, promote to production. Every step was manual. Every transition was a wait.

The obvious bottleneck was not the coding. It was everything around it. A developer would finish a feature at 3pm, open a PR, and then context-switch to something else while they waited for a review. The reviewer would get to it the next morning. Comments would go back and forth. By the time the code was merged, the developer had mentally moved on. Deploying it was another manual step, often batched to end-of-day or end-of-week.

We were not slow at writing code. We were slow at handing it off.

## Picking the right metric

We tried tracking velocity (story points per sprint) and throughput (tickets closed per week), but neither told us what mattered. A team can close a lot of tickets and still take a week per ticket if they are all in flight at once.

Cycle time (the wall-clock hours from "ticket moved to in-progress" to "code running in production") was the metric that mapped to what we felt. When cycle time was high, the team felt stuck. When it dropped, they felt fast.

We measured it with a simple script that pulled timestamps from Jira and GitHub. No fancy tool, just a Python script that ran weekly and dumped a CSV.

## Where the time went

We broke cycle time into segments: coding, waiting-for-review, review-and-rework, waiting-for-deploy, and deploy-to-production.

Coding was about 30% of the total. The rest was wait time and manual steps. Review turnaround alone was 20-25%, not because reviewers were lazy, but because they had their own work and reviews were async.

The deploy segment was smaller but had an outsized psychological cost. Developers did not deploy with confidence. A failed deploy meant a rollback, an investigation, and sometimes a hotfix PR through our multi-branch process. So people batched deploys, which made each one bigger and riskier.

## What the agents do for the developer

I have written about the [AgentCore architecture](/blog/agent-assisted-sdlc-on-bedrock-agentcore) separately, so I will keep this brief. The flow starts at an issue and stops at a pull request. In between, the agent does the mechanical parts:

- **Exploring.** It reads the issue and finds the code that has to change.
- **Coding.** It scaffolds boilerplate, writes initial tests, and fills in repetitive patterns. The developer reviews and edits, not writes from scratch.
- **Critiquing.** It checks its own change for type errors, style violations, test coverage gaps, and patterns we have flagged before. By the time a human reviewer opens the PR, the trivial issues are already fixed.
- **Opening the pull request.** That is where it stops.

Everything after the pull request is still up to people: review, QA, merging and promoting to production. The agent proposes, the developer decides. No agent holds credentials or merges code on its own. This was deliberate. Trust in the system depends on the team knowing they are always in control.

## What changed

**Review turnaround dropped from hours to minutes.** The agent's pre-check catches most of the comments a human reviewer would leave. The human review focuses on logic, architecture, and business correctness, the parts that actually need a brain.

**PR size went down.** When code generation handles the boilerplate, developers naturally scope their PRs tighter. Smaller PRs are faster to review, faster to test, and less risky to deploy.

**Context-switching dropped.** The biggest win, and the hardest to measure. Developers stopped juggling "write code" and "chase review comments." The small fixes are done before the pull request opens.

## The numbers

Average cycle time went from roughly four days to roughly two. That is the "halved" claim, and it held over three months of measurement.

Side effects: PR size dropped by about 40%. Review turnaround went from next-morning to same-hour.

What did not improve: testing and deploying, because the flow does not reach them yet. Cross-team dependencies also stayed slow. When a feature needs a change in another team's service, no amount of automation helps with the conversation.

## What comes next

The flow ends at the pull request for now. I am building a QA agent that tests each change on separate infrastructure, so problems show up before a person spends time on them. Alongside it, I am working on separate infrastructure deployments for all our apps.

## What I would do differently

**Instrument from day one.** We started measuring cycle time after we had already begun building the agent flow. Our "before" baseline is a few weeks of data, not months. If I did it again, I would run the measurement script for a quarter before changing anything.

**Start with the smallest bottleneck.** We started with code and review because they were the most visible pain. In hindsight, deploy automation would have been cheaper to build and would have unlocked confidence faster.

**Show the team their own data first.** The best way to get buy-in for process changes is to show people their own wait times. "You spent 11 hours last week waiting for reviews" is more persuasive than any architecture diagram.

## The takeaway

Halving cycle time was not about writing faster code or hiring more people. It was about removing the waits between steps. Agents are the tool we used, but the insight is simpler: measure where the time goes, and automate the handoffs.

Process improvement is a lead engineer's job. Not just the code, but the system the code moves through.
