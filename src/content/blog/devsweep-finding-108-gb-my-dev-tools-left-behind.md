---
title: 'devsweep: finding the 108 GB my dev tools left behind'
emoji: '🧹'
description: 'My Mac was down to 58 GB free. I cleaned it by hand, then turned the checklist into a small CLI that explains each item and deletes only what you pick.'
date: 2026-11-30
tags: [nodejs, cli, macos, devtools]
---

My 460 GB Mac was down to 58 GB free. Nothing I had made was big. The space went to tools: Xcode simulators, Android SDK parts, a Docker VM, and package caches for every package manager I have ever used. After one afternoon of `du -sh` and careful `rm -rf`, the disk had 166 GB free. Then I turned the checklist into a tool, so I would not have to remember it next time: [devsweep](https://devsweep.jalaj.fyi).

```sh
npx @jalajcodes/devsweep
```

It scans, opens a checklist in the terminal, and asks before it deletes anything.

## Where the space actually was

The surprises were not where I expected:

- **macOS Aerial wallpaper videos: 14 GB.** They sit in a cache inside `com.apple.wallpaper.agent`, and macOS fetches them again only while an Aerial wallpaper is on.
- **iOS simulator runtimes: 58 GB.** Three runtimes, and I only test on the newest one. Deleting the other two freed about 37 GB.
- **Android NDKs: five versions.** Only one was pinned by a project I still build.
- **Yarn, Xcode DerivedData, Gradle, npm:** around 30 GB of caches between them, all rebuilt on demand.

None of this is hard to delete. The hard part is knowing which items are safe and which ones you will miss tomorrow.

## Safe or review

So every item devsweep finds carries a `safety` field. A **safe** item is a cache that its tool rebuilds on demand, and the checklist ticks it for you. A **review** item is something you might still want, and you decide:

```js
// safety  'safe' (rebuilt on demand) or 'review' (you might still want it)
// keep    true if devsweep thinks you still use it; never preselected
.map((i) => ({ ...i, selected: i.safety === 'safe' && !i.keep }))
```

Each item also has a `why`: one line on what the thing is and how it comes back. "Build products and indexes. Xcode rebuilds them on the next build, which takes longer once." I wanted the tool to answer the question I kept asking myself while cleaning by hand.

## Guessing what you still use

The `keep` flag is where it gets useful. devsweep walks your project folders once and reads the NDK version each Android project pins:

```js
const NDK_PIN = /ndkVersion["']?\s*[=:]?\s*["']?(\d+\.\d+\.\d+)/g
const PIN_FILES = new Set(['build.gradle', 'build.gradle.kts', 'gradle.properties', 'app.json', 'app.config.js', 'app.config.ts'])
```

The same regex matches Gradle (`ndkVersion = "27.0.12077973"`), Kotlin DSL and Expo's `app.json`. An NDK that a project pins shows as `pinned by shop-app` and is never ticked by default. A React Native project keeps its Gradle files in `android/app/`, so the code walks up past `android` and `app` to name the project you would recognise.

Emulator images work the same way. Each AVD's `config.ini` names its system image, so an image with no emulator gets the hint `no emulator uses it`. For simulator runtimes, the newest one for each platform is kept by default.

## Let the owning tool delete

Some things should not be removed with `rm`. A simulator runtime is registered with `simctl`, Docker keeps its data inside a VM, and Ollama tracks its models. For those, the item carries a command instead of a path:

```js
command: ['xcrun', 'simctl', 'runtime', 'delete', r.identifier],
```

For Docker it runs `docker system prune -af`, which keeps volumes, so database data survives. Everything else goes through one check before any `rm`:

```js
export function isInside(path, roots) {
  const p = resolve(path)
  return roots.some((root) => {
    const r = resolve(root)
    return p !== r && p.startsWith(r.endsWith(sep) ? r : r + sep)
  })
}
```

A path must be strictly inside your home folder or one of the few folders an item names, such as the Android SDK. The home folder itself does not count, and neither does a sibling such as `/Users/jalaj-old` that only shares a prefix. devsweep never runs `sudo`.

Since version 0.2, review items that devsweep removes itself go to a dated folder in the Trash instead of being deleted, so a wrong pick costs a drag back out of the Trash. Safe caches are still deleted, because nobody wants a Trash full of `DerivedData`.

## Measuring is the slow part

Finding candidates takes milliseconds. Measuring them is slow, because a cache folder can hold hundreds of thousands of files. I hand that to `du -sk` and run six at a time. `du` exits with an error when it meets one unreadable file, but it still prints the totals for everything else, so the code ignores the exit code and sums what it got.

## Shipping it

devsweep has no dependencies, which made packaging simple. It installs from npm as `@jalajcodes/devsweep`, because npm refused the plain name as too close to an existing `dev-sweep`. It also installs from a Homebrew tap, or with a `curl | bash` script that needs only Node. Releases publish to npm with npm trusted publishing, so no npm token is stored in the repository. The landing page is a single HTML file on Cloudflare Workers.

## What I would take from it

- When a tool deletes things, the explanation matters as much as the size. Write the "how it comes back" line for every item.
- Default to keeping anything a project still references. A wrong guess should cost a download, not a broken build.
- If a tool owns its data, ask that tool to delete it.

The code is on [GitHub](https://github.com/jalajcodes/devsweep), and each kind of item is one finder function in `src/targets.js`.
