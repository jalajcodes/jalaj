---
title: 'Bluetooth in a health app: pairing, protocols and 15 metrics from one scale'
emoji: '📡'
description: 'What it takes to integrate Bluetooth and Wi-Fi smart scales with a mobile app — proprietary protocols, real-time sync, and body composition data.'
date: 2026-12-10
tags: [bluetooth, mobile, hardware]
draft: true
---

A smart scale looks simple. You step on it, it shows a number. But behind that number is a surprisingly messy chain: Bluetooth scanning, proprietary byte formats, impedance calculations, and a sync pipeline that has to work when the user's phone is in the other room. I integrated both Bluetooth and Wi-Fi smart scales into HabitNu's app, end to end. Here is what that actually involved.

## Why bother with smart scales

Weight by itself is a poor health metric. Two people can weigh the same and have completely different body compositions. Smart scales measure bioelectrical impedance — they send a tiny current through your feet and measure the resistance — and from that, plus your height, age and gender, they calculate body fat percentage, muscle mass, water percentage, bone mass, BMR, visceral fat, metabolic age and more. Fifteen-plus metrics from one step-on.

For a health app, that is the difference between "you weigh 75 kg" and "your muscle mass is trending up while your body fat is dropping." The second one keeps users engaged.

## BLE vs Wi-Fi

We supported both Bluetooth Low Energy and Wi-Fi scales because different brands use different protocols, and users already own whatever scale they own.

**BLE** scales pair with the phone. Data flows through the app: scale → phone → API. The app has to handle scanning, pairing, and receiving data in real time. The upside is it works anywhere. The downside is the phone has to be nearby.

**Wi-Fi** scales connect to the home network and push data to our server directly. The app never touches the raw data — it just fetches it from the API. The upside is reliability. The downside is the user has to go through Wi-Fi setup, which is a whole separate flow involving QR codes and temporary access points.

From the user's perspective, it should not matter which protocol their scale uses. They step on it and their data appears.

## Pairing is the hardest part

BLE pairing sounds straightforward until you try it on twenty different Android phones. The flow looks like this: scan for nearby devices, filter by the scale's advertised service UUID, present a list, let the user pick theirs, connect, discover GATT services and characteristics, subscribe to notifications, and bond.

The happy path takes about ten seconds. The unhappy paths are endless. The phone's Bluetooth is off. The scale is in pairing mode but not advertising. There are three scales in the room and the user picks the wrong one. The connection drops mid-discovery because the user walked away. Android 12 changed the Bluetooth permission model and half our users had not granted the new one.

We built the pairing flow to be dead simple from the outside — tap "Add scale", step on it, done — and deeply defensive on the inside. Every step has a timeout, a retry, and a human-readable error message.

## Proprietary byte formats

Here is where it gets interesting. BLE has standard profiles for weight scales (the Weight Scale Profile), but most consumer scales only partially implement them, or they stuff extra data into manufacturer-specific characteristics.

One brand sends weight in bytes 2–3 as a little-endian unsigned integer in units of 0.05 kg, with byte 0 carrying a flags field that tells you the unit (kg, lb, st) and whether the measurement is stable. Impedance comes in bytes 4–5. Another brand uses a completely different layout and sends impedance in a separate characteristic with its own notification.

We built a parser for each supported brand. Each parser takes the raw byte array and returns a common data object: `{ weight, impedance, unit, isStable }`. The app does not care which brand it is talking to after that point.

When the documentation exists, great. When it does not — which is most of the time — you are staring at hex dumps, stepping on the scale repeatedly, and comparing the bytes to the number on the display.

## Real-time sync and edge cases

BLE notifications are event-driven. The scale pushes data as the measurement happens. But it does not send everything at once. Weight arrives first, then impedance a few seconds later once the bioelectrical analysis finishes. The app has to assemble a complete measurement from multiple notifications.

There is also the question of what "one measurement" means. If the user steps off and back on within thirty seconds, is that one measurement or two? We went with a debounce: if a new weight reading arrives within fifteen seconds of the last one and the difference is less than 0.5 kg, we treat it as a refinement of the same measurement. Otherwise it is a new one.

For Wi-Fi scales, the data arrives at our API asynchronously. The user might step on the scale, put their phone down, and open the app ten minutes later. The app polls on launch and pulls any new measurements it has not seen.

Offline support matters too. If the BLE measurement comes in and the phone has no internet, we queue it locally and sync when connectivity returns.

## From impedance to body composition

The scale gives you two numbers: weight and impedance. Everything else — body fat, muscle mass, water percentage, bone density, BMR, visceral fat, metabolic age — is calculated using bioelectrical impedance analysis (BIA) equations.

These equations take weight, impedance, height, age and gender as inputs. They are well-studied but not perfectly accurate — BIA is an estimation, not a measurement. We use published regression formulas and display the results with appropriate precision (one decimal place, not three).

The calculations run on the server, not on the phone. This keeps the logic in one place, makes it testable, and means we can improve the formulas without shipping an app update.

## What I learned

**Hardware integration is 20% protocol and 80% edge cases.** The pairing code took a week. The edge cases — reconnection, permission changes, Android vs iOS differences, scale firmware bugs — took months.

**Test on real devices.** BLE behaviour varies wildly between phone models. The simulator is useless for Bluetooth work. We kept a shelf of test phones and three different scale brands.

**Users do not read instructions.** The pairing flow has to be obvious without documentation. If you need a help page, you have already lost.

**Battery matters.** Keep BLE scanning to a minimum — it drains the phone battery. Connect only when needed, disconnect when done, and never leave a scan running in the background.

The whole integration — BLE, Wi-Fi, parsing, calculation, sync — ships as one seamless feature. The user steps on a scale and sees fifteen metrics in the app. That is the goal. Everything else is plumbing.
