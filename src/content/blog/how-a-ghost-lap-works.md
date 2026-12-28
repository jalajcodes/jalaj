---
title: 'How a ghost lap works'
emoji: '👻'
description: 'The see-through car you race in Tokyo Bay Nights is not a video. It is a list of positions, ten a second, that fits a whole lap in 12 KB.'
date: 2027-01-01
draft: true
tags: [games, typescript, cloudflare]
---

[Tokyo Bay Nights](/tokyo-bay-nights/), the driving game on this site, now has shadow races. Pick a recorded lap from the [leaderboard](/leaderboard/?game=tokyo) and you start beside a see-through blue car that drives it again, bend for bend.

I had raced ghosts like this in other games for years without asking how they work. The answer is simpler than I expected.

## A flipbook, not a film

Imagine running around a playground while a friend takes a photo of you ten times a second. Flip through the photos quickly and you are running again.

A ghost is that flipbook, except that each photo is seven numbers: three for where the car is, and four for which way it is turned. These are real rows from a lap my test driver drove, rounded to fit the page:

| Time  | x      | y     | z      | Rotation                 |
| ----- | ------ | ----- | ------ | ------------------------ |
| 0.0 s | 55.00  | 17.00 | 493.91 | 0.00, -0.71, 0.00, 0.71  |
| 0.1 s | 54.97  | 17.00 | 493.91 | 0.00, -0.71, 0.00, 0.71  |
| 5.0 s | -66.31 | 17.03 | 497.94 | 0.00, -0.71, 0.00, 0.70  |
| 5.1 s | -70.31 | 17.03 | 497.84 | 0.00, -0.72, 0.00, 0.70 |

Positions are in metres, and the car is 17 m up because the race starts on a bridge. The rotation is a quaternion, which takes four numbers instead of three but turns smoothly from one sample to the next.

Speed is not saved, because it is already there. In the first tenth of a second the car moves 3 cm. Between 5.0 and 5.1 seconds it moves 4 m, which is about 144 km/h.

## Making it small

That lap took a little over 66 seconds, so it has 664 rows. Written out as text, the numbers would be several times larger than they need to be. Instead, each one is stored as a 16-bit whole number:

```ts
const SCALE = [32, 32, 32, 32767, 32767, 32767, 32767]
const ints = Int16Array.from(samples, (v, i) => Math.round(v * SCALE[i % 7]))
```

Multiplying a position by 32 before rounding keeps it accurate to about 3 cm, and nobody can see 3 cm at 144 km/h. The result is encoded as base64 so that it can travel inside JSON. The whole lap comes to 12 KB.

## Filling the gaps

Ten positions a second would look like a slideshow on a screen that draws sixty frames or more. So the game draws a curve through the samples and places the car along it. Straight lines between them would work too, but every bend would turn into a row of small corners.

The ghost has no physics. It cannot be hit, it does not know you are there, and it drives the same lap however hard you try to block it.

It also fades out when it is very close to you or the camera. Both cars start on the same spot, and without the fade you would begin every race inside a blue car.

## Who is ahead?

The game says something like "1.2 s behind" while you drive. Comparing positions does not give you that, because the gap in metres depends on how fast you are both going.

Instead, the game measures how far around the loop you are, then asks when the ghost had covered the same distance. The difference between the two times is the gap.

## The recording is also evidence

A browser can send any lap time it likes. Before this, the server had only a number to judge. Now a lap of under three minutes has to come with its recording, and the server checks a few things:

- It starts and ends at the start line.
- It has the right number of samples for the time.
- The car never moves impossibly far between two samples.
- The path is long enough to be a whole lap.

In my tests that caught shortcuts, sped-up laps and times with a few seconds shaved off. It does not stop someone patient enough to build a believable fake, but making one is now more work than driving the lap.

## How other games do it

Broadly, there are two ways to record a game.

**Save where things were.** This is what I did. It is easy to get right, and it survives changes to the physics, because nothing is simulated again.

**Save what the player pressed.** The replay starts the game again and feeds it the same input. The demos in the original Doom work like this, and so do replays in StarCraft II, which store the players' commands. The files are tiny, but the game has to behave in exactly the same way every time. Change one rule in an update and the old replays go wrong.

Either way, the game draws the scene again rather than playing a film. That is why so many replays let you move the camera.

## Race one

[Start the game](/tokyo-bay-nights/), pause, and open Lap times. Any lap with a Race button has a ghost, and that includes your own five fastest. Racing yourself is the hardest one, because you know exactly where you went wrong.

The code is in [`tape.ts`](https://github.com/jalajcodes/jalaj/blob/main/src/games/tokyo-bay-nights/tape.ts) and [`ghost.ts`](https://github.com/jalajcodes/jalaj/blob/main/src/games/tokyo-bay-nights/ghost.ts).
