---
title: 'When to use agents and when to use a script'
emoji: '🤖'
description: 'A practical decision framework for choosing between AI agent orchestration and a deterministic script, from someone who has built both.'
date: 2026-12-09
tags: [ai, agents, engineering]
---

I have built both: an [agent-assisted delivery flow](/blog/agent-assisted-sdlc-on-bedrock-agentcore) on Amazon Bedrock AgentCore, and plenty of plain scripts that move data, run checks, and automate deploys. The question I get most often is: "Should this be an agent?" Usually, the answer is no.

## What an agent actually is

Strip away the hype and an agent is a loop: observe the current state, decide what to do next, do it, observe the new state, repeat. The defining property is that the agent decides the next step at runtime, not the developer at write time.

A script is the opposite. The developer decides every step when they write the code. The input may vary, but the path through the code does not.

The difference matters because it determines where complexity lives. In a script, complexity is in the code: you can read it, test it, debug it. In an agent, complexity is in the model's decisions. You can observe them, but you cannot step through them the way you step through code.

## When a script wins

**The steps are known in advance.** If you can write a flowchart of the entire process before you start coding, you do not need an agent. You need a script. Data pipelines, cron jobs, file transformations, API integrations with known schemas: all scripts.

**Latency matters.** Every agent step includes at least one LLM call. That is 500ms to 3 seconds per step, depending on the model and the input size. A script that does the same work in 50ms is a better choice when speed matters.

**Cost matters at volume.** A script costs CPU time; an agent costs API calls. If you are running this 10,000 times a day, the difference between $0 and $0.05 per run adds up.

**Determinism matters.** When the same input must always produce the same output, like financial calculations, compliance checks, data validation: a script is the only responsible choice. An LLM will give you a _slightly different_ answer each time, and "slightly different" in finance means "wrong."

**Debuggability matters.** When a script fails, you get a stack trace and a line number. When an agent fails, you get a chain of model decisions that may or may not make sense in retrospect. If the failure mode needs to be investigated by an on-call engineer at 2am, make it a script.

## When an agent wins

**The task requires judgment.** "Is this code review comment valid?" cannot be answered by an `if` statement. The agent needs to understand the code, the comment, and the context to decide.

**The steps depend on what the previous step found.** An agent that researches a topic might search, read the results, decide to search again with different terms, then synthesise. The number and content of the steps are not known in advance.

**Natural language is the interface.** When the input is a user's question, a support ticket, or a document to summarise, the task is inherently linguistic. A regex will not get you there.

**The problem space is too large to enumerate.** A code review agent deals with any code in any language. You cannot hardcode a rule for every possible issue. The model's generalisation is the whole point.

## The decision framework

I use a simple 2×2:

|  | Steps are predictable | Steps depend on what you find |
|---|---|---|
| **Input is structured** | Script | Script with one agent step |
| **Input is unstructured** | Script with one agent step | Agent |

Most real-world cases land in the middle: a script with one or two agent steps. Our delivery flow is exactly this. The pipeline (issue, explore, code, critique, pull request) is a deterministic sequence. But within each step, an agent handles the ambiguous part: "Where does this change belong?" "Does this code look correct?" "Is this PR ready for a person to review?"

The script orchestrates. The agent decides.

## Common mistakes

**Using an agent where a regex would do.** I have seen "AI-powered" string formatting, email validation, and date parsing. If the input has a known structure and the output has a known structure, write a function.

**Chaining agents when a single prompt would work.** Agent A extracts data, passes it to Agent B for analysis, which passes it to Agent C for formatting. This could be one prompt with structured output. Every agent hop adds latency, cost, and a chance for the chain to break.

**No fallback.** What happens when the agent gets stuck? When the model returns garbage? When the API is down? Every agent needs a fallback path: a default action, a human handoff, or a graceful degradation. "It just fails" is not a plan.

**Trusting the output without validation.** The agent is a suggestion engine. If its output matters (and it does, or you would not be using an agent), validate it programmatically. Check the JSON schema. Verify the constraints. Run the generated code in a sandbox.

## The economics

A script costs essentially nothing per run. An agent costs $0.01 to $1+ per invocation, depending on the model, the number of steps, and the input size.

The ROI calculation: if the task would take a human 10 minutes and the agent does it in 30 seconds for $0.05, that is worth it. If the task takes a human 2 seconds and a script does it in 0.1 seconds for free, the agent is a waste of money.

Volume changes the math. An agent that costs $0.05 per run and handles 100 requests a day is $5/day, that's fine. The same agent handling 100,000 requests a day is $5,000/day, probably not fine unless each request was going to cost $50 of human time.

## My rule of thumb

Start with a script. Write the deterministic parts first. When you hit a step where you cannot write the `if` statement, where the decision requires understanding, judgment, or generalisation, that step becomes an agent call.

Keep the agent's scope small. One decision, not an entire workflow. The smaller the agent's job, the easier it is to validate its output, debug its failures, and replace it if something better comes along.

And always, always have a human checkpoint for high-stakes steps. The agent proposes, the human decides. That is not a limitation, it is the design.
