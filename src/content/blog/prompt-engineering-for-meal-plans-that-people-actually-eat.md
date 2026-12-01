---
title: 'Prompt engineering for meal plans that people actually eat'
emoji: '🍽️'
description: 'How I structured LLM prompts for a real meal planner — dietary constraints, cultural preferences, failure modes, and the grocery list trick.'
date: 2026-12-07
tags: [ai, llms, product]
draft: true
---

At HabitNu, I built an AI-powered meal planner that takes a user's dietary preferences, health goals, and restrictions, and generates a personalised weekly meal plan with recipes, nutritional breakdown, and a grocery list. Here is what I learned about making LLMs produce output that real people will actually cook.

## The product requirement

The spec sounded simple: user fills in their profile (vegetarian, wants to lose weight, allergic to peanuts, prefers Indian food), and the system generates seven days of meals with recipes they can follow.

The hard part was not generating text. LLMs are great at generating text. The hard part was generating text that was correct, safe, practical, and consistent — every time, for every user, across every dietary combination.

## Structuring the prompt

The system prompt sets the persona: a registered dietitian who writes structured JSON, not prose. This is critical. If you let the model free-form its output, you will spend more time parsing than generating.

The output format is a JSON schema: an array of days, each with meals (breakfast, lunch, dinner, snacks), each meal with a name, ingredients, preparation steps, and per-serving macros. The model fills this structure; it does not decide the structure.

The user's profile goes into the prompt as structured context, not as a paragraph. Instead of "The user is vegetarian and allergic to peanuts", we pass a constraints block:

```
diet: vegetarian
allergies: [peanuts, tree nuts]
cuisine_preference: [indian, mediterranean]
calorie_target: 1800
goal: weight_loss
```

We include two few-shot examples: one good plan and one bad plan (with annotations explaining why it is bad). The bad example teaches the model about common failures — a plan that hits calorie targets but serves dal for every meal, or a plan with complex French recipes for a weeknight dinner.

## Handling constraints

Not all constraints are equal. We split them into two tiers:

**Hard constraints** are safety-critical. Peanut allergy means zero peanuts — not "try to avoid peanuts." These are enforced both in the prompt (explicit instruction to never include the allergen) and in a post-generation validation step that scans every ingredient list. If validation fails, we regenerate. No exceptions.

**Soft constraints** are preferences. "I do not like broccoli" means avoid broccoli when possible, but if it shows up in a stir-fry, that is not dangerous. "Prefer Indian food" means the plan should lean Indian, but a Mediterranean lunch is fine.

Cultural and religious dietary requirements sit in between. Halal, kosher, Jain — these are hard constraints for the people who follow them, even though they are technically preferences in a database schema. We treat them as hard constraints.

## Failure modes

Every LLM-powered feature has failure modes. Here are the ones we hit:

**The fancy restaurant problem.** Left to its own devices, the model defaults to restaurant-quality recipes. Seared duck breast with a balsamic reduction is a great dinner — if you are a chef with two free hours. We added explicit constraints: meals should use common ingredients, take under 30 minutes of active prep, and not require specialised equipment.

**Nutritional drift.** The model hits the daily calorie target but ignores macros. A 1,800-calorie day that is 70% carbs is not useful for someone trying to lose weight. We pass macro ratios in the prompt (e.g., 40% carbs, 30% protein, 30% fat) and validate the output against them.

**Repetition.** Chicken breast for lunch five days in a row. The model optimises for constraint satisfaction, and chicken is a safe choice. We added a diversity rule: no protein source more than twice in a week, no identical meal repeated.

**Hallucinated ingredients.** "Dragon fruit compote" sounds great, but dragon fruit is not available in most Indian grocery stores. We maintain a regional ingredient availability list and validate against it. If an ingredient is not on the list, the meal gets regenerated.

## The grocery list trick

We generate the meal plan first, then derive the grocery list in a second LLM call. Trying to do both at once produces worse results for both.

The second call takes the full meal plan as input and produces a deduplicated, aggregated grocery list. "2 chicken breasts for Monday's dinner + 1 for Wednesday's lunch = 3 chicken breasts." Items are grouped by store section — produce, dairy, pantry, protein — so the list maps to how you actually walk through a store.

This two-pass approach is more expensive (two LLM calls instead of one), but the quality difference is worth it. The first call focuses on meal quality; the second focuses on shopping practicality.

## Nutritional breakdown

Here is a decision that saved us a lot of trouble: the LLM picks the meals, but a nutrition database scores them.

We do not trust the model's calorie counts. Instead, each ingredient maps to a nutrition database entry, and we calculate macros from the database values. The model's job is to suggest meals that taste good and satisfy constraints. The database's job is to tell us what those meals actually contain.

This separation of concerns means we can swap models without re-validating nutrition accuracy, and we can update the nutrition database without rewriting prompts.

## What I learned about LLMs in production

**Structured output is non-negotiable.** Parse JSON, not prose. If the model returns something that does not match the schema, reject it and retry. Do not try to extract structure from freeform text — you will lose.

**Validate everything.** The model is a suggestion engine, not a source of truth. Every hard constraint needs a programmatic check on the output. "I told the model not to include peanuts" is not a safety strategy.

**The prompt is code.** Version it, test it, review it in pull requests. We have a test suite that runs the prompt against 20 user profiles and checks the output for constraint violations, nutritional accuracy, and diversity. When someone changes the prompt, the tests run.

**Users do not care how it works.** They care if dinner is good. All of this engineering is invisible to the person who opens the app on Sunday evening and wants to know what to cook this week. That is the point.
