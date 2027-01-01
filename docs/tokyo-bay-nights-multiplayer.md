# Tokyo Bay Nights: playing with friends

A plan, not built yet. Prices and limits are from Cloudflare's Durable Objects docs, read on 1 January 2027.

## What to build first

A private room for up to 4 friends. One person presses "Play with friends" and gets a link. Anyone who opens it appears in the same city, and any of them can start a race on the three tracks.

In the first version friends see each other drive, walk, sail, honk and race. They do **not** share traffic, pedestrians, police, jobs or damage: each player keeps their own. That is the largest saving in the whole plan. Sharing them would mean running the city on a server, and the city is about 30 cars and their physics for each player.

Left out on purpose: public rooms with strangers, text or voice chat, and shooting each other. The first two need moderation. The third needs a server that decides who was hit.

## How it works

1. `POST /api/rooms` makes a room code. The Worker passes `GET /api/rooms/:code/socket` to a Durable Object, which is one small program that lives as long as the room does and holds everyone's connection.
2. Each browser runs its own physics for its own player, as now, and sends where it is 10 times a second.
3. The room passes each message on to the others. It checks size, rate and speed, and runs no physics.
4. Each browser draws the others 150 ms in the past, sliding between the last two positions. That hides uneven networks.

Most of step 4 exists. A shadow race already plays back positions recorded 10 times a second and slides between them (`tape.ts`, `ghost.ts`). A friend is a shadow whose recording is arriving live.

### Messages

| Message | From | Contents | How often |
| --- | --- | --- | --- |
| `move` | player | time, position, rotation, speed, steering, vehicle, on foot or not: about 32 bytes, binary | 10 a second, 1 every 15 seconds when still |
| `hello`, `bye` | room | player number, name, vehicle, color | on joining and leaving |
| `horn` | player | nothing else | when pressed |
| `race` | room | track, grid places, start time | once a race |
| `lap` | player | finish time | once a race |

### Racing together

The room picks a start time a few seconds ahead and sends it to everyone. Each browser measures how far its clock is from the room's, so the lights go out at the same moment for all. Each browser times its own lap, and the room lists the results.

Friends' cars should be see-through and not solid at first, like shadows. With 150 ms of delay, two players each see themselves slightly ahead, so solid cars would crash into things that are not there. Soft bumping can come later.

## What changes in the code

| Where | Change |
| --- | --- |
| `worker/room.ts` (new) | The Durable Object: joining, passing messages on, race starts, limits |
| `worker/index.ts`, `wrangler.jsonc` | Two routes, the binding and a SQLite class migration |
| `net.ts` (new) | Connection, clock offset, reconnecting, packing a `move` |
| `friends.ts` (new) | Draws the others: a vehicle or a person, a name above it, a dot on the map |
| `ghost.ts` | Split the sliding between positions out, so both can use it |
| `missions.ts` | `lapOf` takes its start time from the room when there is one |
| `tokyo-bay-nights.astro`, `main.ts` | A "Play with friends" screen with a name, a link to copy and who is here |

Pausing also has to change. A paused player's car must stay put for the others instead of freezing mid-corner.

## Cost

A room of 4 sends 40 messages a second, or 144,000 an hour. Cloudflare counts 20 incoming messages as 1 request and does not charge for outgoing ones.

| | One room for one hour | Free plan allows | Room-hours on the free plan |
| --- | --- | --- | --- |
| Requests | 7,200 | 100,000 a day | about 13 a day |
| Duration | 461 GB-s | 13,000 GB-s a day | about 28 a day |

- Requests run out first, at about 13 room-hours a day for the whole account. Past a limit, Durable Objects may return errors, so the game must fall back to playing alone with a clear message.
- On the paid plan, usage past the included amount costs about $0.007 for each room-hour.
- Use the WebSocket Hibernation API. The room can then sleep between messages when nobody moves, which cuts the duration bill.
- Players who stand still should send 1 message every 15 seconds. That is enough to show they are still there.

## Cheating and safety

- The room trusts browsers about position, which is fine among friends. It should still drop messages that are too large, too frequent or faster than any car.
- Laps from a shared race go to the leaderboard through the existing checks in `worker/laps.ts`. Nothing new is trusted.
- Room codes are random, at least 8 characters, and stop working when the room empties. Names go through the existing `cleanName` filter.
- Limit rooms made per hour for each hashed IP address, like laps.
- The room sees everyone's IP address but must never send it to the others. Passing messages through the room, instead of browser to browser, is what keeps addresses private.

## Order of work

1. **See each other.** Room, link, joining and leaving, friends drawn in cars and on foot. Worth playing by itself, and it proves the hard part. Test with two browsers, then two phones on mobile data.
2. **Race each other.** Shared start, results, race again.
3. **Polish.** Names, map dots, horns, boats, reconnecting after a drop, falling back when the limit is hit.
4. **Only if people use it.** Solid cars, riding as a passenger, a shared police chase.

Stop after step 1 if it does not feel good at 150 ms. Everything later depends on it.

## To decide before starting

- **4 players or more?** Messages in grow with players, but messages out grow with the square of them. 4 is the suggestion; 8 would still work.
- **Free or paid plan?** Free is enough to launch to friends. A busy day could use it up.
- **Can friends join by link only?** Suggested yes. A public list of rooms brings strangers, and with them moderation.

Sources: [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), [limits](https://developers.cloudflare.com/durable-objects/platform/limits/).
