# ROLLCALL

**One AI on every call from a big event at once.** At a concert, festival or stadium, it checks what callers say against each other and tells only the people a report affects. A person approves every rescue. At a real event, fans would reach it through a phone number and QR code on the stadium screens and in the event app; in the demo, they join by QR code on LiveKit.

![ROLLCALL live screen: the collapsed Reichsbrücke in red, the van's new route in green, news travelling to the people who need it](docs/screen.jpg)

▶ **[Watch the 2-minute demo](demo-video/rollcall-2min.mp4)** (short version without narration: [rollcall-stadium.mp4](demo-video/rollcall-stadium.mp4)): a concert night in the Ernst Happel Stadion (an exercise), recorded live on 18 December 2026. Three fans on three separate Mazed Percept-1 calls: someone collapses on the pitch, a fan in Sector C reports a knife, and another fan there says it was a phone. Only the people in Sector C and the rerouted paramedic are told; the report becomes Disputed and a person decides. The only button pressed is Approve.

▶ The flood story, also recorded live: [watch the 1-minute flood demo](demo-video/rollcall-demo.mp4). A witness says a bridge is gone, the van driver's AI gives him a new route by itself, and a third caller disagrees, so the report becomes Disputed. The same recording, uncut: [rollcall-demo-unedited.mp4](demo-video/rollcall-demo-unedited.mp4).

## Why
At a big event, many people call about the same incident at once. Some are right, some panic, some are wrong. One control room can't talk to all of them. In Seoul in 2022, 11 emergency calls warned police of deadly crowding, the first nearly four hours before the crush; at least 156 people died. The Ernst Happel Stadion had over 50,000 concert guests a day at the Coldplay concerts in 2024. At the Donauinselfest 2026, the Samariterbund had 250 paramedics on duty each day and helped 740 times. Sources: [WHY.md](WHY.md).

## What it does
Live demo (an exercise): a concert night in the Ernst Happel Stadion (`start.ps1 -World stadium`, then **▶ Play story**). A fan on the pitch reports someone unconscious, and a person approves the paramedic. A fan in Sector C reports a knife: only the people in Sector C and the paramedic whose route went past it are told, and Security is proposed. A second fan in Sector C says it was a phone, so the report becomes Disputed and a person decides. Fans in Sectors A and B hear nothing.
- **Listens to everyone at once.** Each caller talks to an AI (Mazed Percept-1, voice and camera), in English or German.
- **Passes news only to the people it affects.** A knife in Sector C warns the fans in Sector C and reroutes the paramedic walking past it, and their AI says so mid-call. Nobody else is told. Only a person on the screen can press **Tell everyone**. The flood story does the same on a real OpenStreetMap map of Vienna (1,288 named streets).
- **Doesn't believe anyone blindly.** Every claim starts as *unconfirmed*. A second caller confirms or disputes it, and ROLLCALL asks the nearest witness. A false report is corrected on every call it reached. A crowd of fake callers can't clear a danger two witnesses confirmed.
- **Keeps a human in charge.** The AI proposes rescues, and a person approves them. A person can overrule any report.
- **Anyone can join.** QR codes turn every phone in the room into a caller.

## Unlike other voice agents
Most voice agents are one AI talking to one person. ROLLCALL is one AI connecting many people: a shared memory across all live calls, cross-checking of claims, and routing on a real map.

## Proof
- About 10 s from a witness's last word to the driver hearing the reroute on a separate live call. ROLLCALL's own part is under 1 s. ([MEASUREMENTS.md](MEASUREMENTS.md))
- 134 test situations, including rumours, lies, corrections, German speech and fake callers. All are decided correctly, even with the simple word rules and no AI: `node simulate.mjs`.
- 20 callers at once: every check passed, with a 13 ms median reply time.
- How Grok Build helped: [GROK-BUILD.md](GROK-BUILD.md). Who did what: [CONTRIBUTORS.md](CONTRIBUTORS.md).

Written before and during the event (17–18 December 2026). Only use code written before 12:00 if the hosts allow prepared code.

## What was built when
- **Before the event** (first commit, 12:59): the coordination engine (`engine.mjs`), the Grok brain and word rules (`brain.mjs`), the Vienna map and routing (`maps.mjs`, `vienna-roads.json`), a first live screen, and the first 48 Vienna tests.
- **During the event:** browser phones and QR join codes; Mazed Percept-1 voice and camera calls (`percept/`, `voice.html`, `livekit.mjs`); Percept-1 sending structured facts (`facts.mjs`); news pushed into live calls; the MCP endpoint; the festival story; the proof runs; the replay panel; news drawn travelling on the map; protection against fake callers; and Grok Build's fixes for the phrases testers used ([GROK-BUILD.md](GROK-BUILD.md)).
- Measured results: [MEASUREMENTS.md](MEASUREMENTS.md).

## Start everything (one command)
```powershell
powershell -ExecutionPolicy Bypass -File start.ps1
```
This opens a public cloudflared tunnel, starts the server, and starts the Mazed Percept-1 agent if `.env` has its keys. It prints:
- **Live screen** (open on the laptop, project it): `http://127.0.0.1:8788/?key=<admin key>`
- **Phones join**: the QR codes under **Join codes** on the screen, or the printed link
- **For Mazed / other voice platforms**: `<tunnel>/turn?key=<call key>` (or `<tunnel>/mcp?key=<call key>` for MCP)

The tunnel address changes on every start. Keep the admin key private: it can approve rescues. Callers only ever get the call key.

## Settings: `.env` (copy `.env.example`)
| Line | What it does |
|---|---|
| `XAI_API_KEY` | Grok as the brain. Without it, simple word rules are used. |
| `MAZED_API_KEY` | Mazed Percept-1 voice agent (`mzd_…`) |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Your LiveKit Cloud project, needed by Percept-1 |
| `MAP=town` | The invented backup town instead of Vienna |
| `WORLD=festival` | The Donauinsel festival story instead of the flood |

## Three ways to call in
1. **Mazed Percept-1 voice + camera** (`voice.html`, `percept/agent.py`): the caller's phone joins a LiveKit room, Percept-1 talks with them and sees their camera. Everything they say goes to ROLLCALL; news for them is pushed into the live call in under a second, and Percept-1 says it in its own voice (about 10 s from one caller's last word to another caller hearing it, see MEASUREMENTS.md). English only (Percept-1 beta). One-time setup: `powershell -ExecutionPolicy Bypass -File percept\setup.ps1`.
2. **Browser phone** (`phone.html`): speech or typing, English or German, no accounts. Works on any phone through the tunnel. Fallback if LiveKit or Mazed has trouble.
3. **Any voice platform**: POST `/turn` with `caller` and `text`, or MCP at `/mcp` (tool `rollcall_turn`). `rollcall-openapi.json` describes `/turn`. `mazed-agent.txt` is the agent prompt for such platforms.

## Test it
- `node simulate.mjs`: 134 test situations (Vienna 68, festival 16, backup town 50), with perfect understanding and with the word rules.
- `node proof.mjs`: the proof score. With `XAI_API_KEY`, Grok plays the callers (messy, partly German speech) and Grok is the brain. Without it: word rules + generated messy speech. Writes `proof.html` and `proof-latest.json` (shown on the screen).
- `node proof.mjs --live http://127.0.0.1:8788 --callers 20`: 20 callers at once against the running server.
- `node qr.mjs --test`: QR encoder self-test.
- `voice-tests/`: fake callers that speak synthesised audio into real Percept-1 calls (see MEASUREMENTS.md).

## Files
| File | What it does |
|---|---|
| `server.mjs` | Calls in (`/turn`, `/mcp`, phones), live screen, LiveKit tokens |
| `brain.mjs` | Grok turns a sentence into facts; word rules are the backup |
| `engine.mjs` | Shared memory, routes, cross-checking, approvals, who gets told |
| `screen.html` | Live map, approvals, replay, join codes, proof badge |
| `phone.html`, `voice.html` | Browser phone; Percept-1 voice + camera call |
| `percept/agent.py` | The Mazed Percept-1 agent (LiveKit Agents, Python) |
| `livekit.mjs`, `mcp.mjs`, `qr.mjs` | LiveKit join tokens, MCP endpoint, QR codes |
| `maps.mjs` | Routes, detours and recognising street names |
| `world-vienna.json`, `world-festival.json`, `world.json` | Places and 10 / 6 / 4 roles |
| `vienna-roads.json`, `build-map.mjs` | Streets, bridges, water and parks from OpenStreetMap |
| `scenarios*.mjs`, `simulate.mjs`, `proof.mjs`, `mock-grok.mjs` | Tests and the proof |
| `make-kit.mjs` | Rebuilds the printable `demo-kit` files |
| `start.ps1` | Starts tunnel, server and Percept-1 agent together |

## Team
See `CONTRIBUTORS.md`. Who does what today: `TEAM-PLAN.md`.

Map data: © OpenStreetMap contributors, available under the Open Database License. Keep the credit visible on the map.
