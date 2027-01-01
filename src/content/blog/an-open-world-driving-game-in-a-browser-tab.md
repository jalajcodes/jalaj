---
title: 'An open-world driving game in a browser tab'
emoji: '🏙️'
description: 'How Tokyo Bay Nights works: a procedural Japanese port city in Three.js and WebGPU, car physics on Rapier (Rust compiled to WebAssembly), and no model, texture or audio files.'
date: 2026-12-26
tags: [webgpu, wasm, games, typescript]
---

There is now a small city on this site. [Tokyo Bay Nights](/tokyo-bay-nights/) is an open-world driving game: you are Mika Arai, a courier who owes a mechanic for a gearbox. There is traffic to weave through, police to lose, twelve jobs to finish, street races on an elevated expressway, a train to catch and 30 daruma dolls hidden around town.

It belongs to a genre I have always liked, but the city, the characters, the story and the music are its own. The streets are invented too. Please do not use it to navigate the real Tokyo.

I built it with Claude Code. It is almost 9,000 lines of TypeScript, and this post covers the parts I found interesting.

## The stack

- **Three.js with its WebGPU renderer.** It falls back to WebGL 2 where WebGPU is missing. Shaders are written once, in TSL, and compiled for whichever backend is running.
- **Rapier for physics.** It is a Rust engine compiled to WebAssembly.
- **Astro for the page.** The game is one route on this site. No other page loads any of its code.

There are no model, texture or sound files. Everything you see and hear is generated when the page loads, apart from the title font. The game is one script of about 1.4 MB with Brotli, and much of that is the physics engine.

## A city from a seed

The map is an 8 × 8 grid of blocks on an island. A seeded random generator fills each block according to its district: neon streets in the middle, tiled-roof houses around them, containers and cranes to the east, hotels and a beach to the west. The same seed always gives the same city, so a job can say "the car outside the hotel" and be right.

A city has a lot of windows, and modelling them would be hopeless. Instead, the walls are stretched boxes, or cylinders for the round towers, and the windows are drawn in the shader. It takes the position of each pixel on the wall, works out which window it falls in, and hashes that window's number to decide whether somebody is home:

```ts
const cell = vec2(uv().x.mul(columns), height.div(floorHeight))
const id = floor(cell)
const lit = step(hash(id.x.add(id.y.mul(131)).add(building.mul(7919))), 0.4)
```

The rooms behind the glass are not there either. For each pixel the shader follows your line of sight into an imaginary box and works out whether it hits the back wall, a side wall, the floor or the ceiling. Drive past a shop and its shelves shift behind the window as real ones would, for the price of a little arithmetic. Ledges, balconies, roof tanks and awnings are real geometry, all merged into one mesh.

All the buildings of one style are then a single draw call. The lit windows fade in as the sun goes down, because they are multiplied by one `night` value that the whole scene shares.

The neon signs come from one canvas, painted at startup with the Japanese font your system already has.

## Rain is a second camera

When it rains, the road becomes a mirror. The ground swaps to a material that renders the city a second time from below, and a little noise bends the result so that the signs smear like they do on wet asphalt. Only the highest graphics setting does this, because it draws much of the city twice.

The tyres also lose grip. That is one number again.

## Cars are four springs

Each car is a rigid body with no real wheels. At every physics step, four rays point down from the corners. Where a ray hits the road, the car gets three pushes:

1. **Up**, from a spring and a damper. That is the suspension.
2. **Sideways**, to cancel any sliding, up to the limit of the tyre's grip.
3. **Forwards or backwards**, from the engine or the brakes.

The second one is where the fun is. While the sideways push stays under the limit, the car follows its wheels. Past the limit, it slides. The handbrake just lowers the limit on the back wheels to 42%, and that one number is the drift button.

Motorbikes came later and cheat a little: they stand on the same four springs, but only two wheels are drawn, and the lean into a bend is drawn too.

Traffic and police use exactly the same car. They have no special movement code, only a driver that decides on steering and throttle, so they can be rammed, spun and stuck like you can.

## Police that can lose you

My first version of the police was unfair. New patrol cars appeared near the player even when nobody could see them, so hiding did nothing.

Now the police only know where you were **last seen**. Each unit checks its line of sight with a ray. If no unit can see you, they drive to the last sighting and search around it, and a timer runs down. Turn two corners and stay quiet, and they give up.

Fixing that exposed a second bug. Patrol cars spawned facing a random direction and could not turn around, so some of them drove a full lap of the block before joining the chase. They now start in a lane that leads towards you.

## Jobs are generators

A job is a sequence of "wait until this is true" steps, which is what a generator function is good at. The game calls `next()` once per physics step:

```ts
*patrol() {
  while (player.car !== patrolCar) yield
  police.crime(0, 3)
  yield* this.reach('Bring the patrol car to Kuroda Motors', garage)
}
```

There is no state machine and no list of flags. The current line of the function is the state. If the car sinks or the clock runs out, `reach` throws, and the job fails in one place.

## The sound

Each engine is built one firing at a time: a puff of pressure for every cylinder, in its real firing order and never quite the same twice, sent down an echoing exhaust pipe. That makes the V8 burble and the diesel van clatter. The game makes short loops of this at several engine speeds and fades between them as you drive, with fake gears so the pitch climbs and drops. The sea is filtered noise that gets louder near the shore. The three radio stations are not recordings: a small scheduler composes them a few notes at a time while you drive.

## Testing a city

Clicking through twelve jobs after every change would take all evening. Since the game advances in fixed steps, a script can run it faster than real time. I used that to let the traffic run for 90 simulated seconds and check that nobody crashed, and to play every job from start to finish by jumping between its objectives.

Jumping proves that a job can be finished, not that it is any fun. So I wrote a bot that really drives: it steers, brakes, gets stuck and runs from the police. It drove the jobs over and over, and I set the time limits from its results. It also found things I had missed:

- When a patrol car rammed you, the game counted it as **your** crime. Every hit raised your wanted level, which sent more cars to hit you. Now only the faster car gets the blame.
- Ramming a car did so little damage that two of the jobs were close to endless.
- One time limit was simply too short. The bot failed that job on every try until I raised it.

A bot is not a person. It never gets bored or curious, so the limits are a starting point.

It also settled where the time goes. In one measurement on my Mac, a frame needed about 5 ms of CPU time. All the game logic was under 1 ms of that, and the WebAssembly physics step about 0.2 ms. The rest was handing the scene to the GPU. So when the game runs slowly, the fix is fewer pixels, not less simulation, and it lowers its own graphics setting if the frame rate stays low.

## Go for a drive

[Play it here](/tokyo-bay-nights/). A keyboard and mouse work best, a gamepad works too, and phones get on-screen controls. Your progress is saved in your browser. Lap times of the Bay Loop can be posted, under a name you choose, to a [shared leaderboard](/leaderboard/?game=tokyo), and you can race a see-through replay of the recorded laps on it.

If you only do one thing, take the red car from the garage to the long pier at sunset. The [source is on GitHub](https://github.com/jalajcodes/jalaj/tree/main/src/games/tokyo-bay-nights).
