# ROLLCALL

One AI on many calls at once. News from one call changes what it says in the others, live.

Written before and during the event (17–18 December 2026). Only use code written before 12:00 if the hosts allow prepared code.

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
1. **Mazed Percept-1 voice + camera** (`voice.html`, `percept/agent.py`): the caller's phone joins a LiveKit room, Percept-1 talks with them and sees their camera. Everything they say goes to ROLLCALL; news for them is pushed into the live call within about a second. English only (Percept-1 beta). One-time setup: `powershell -ExecutionPolicy Bypass -File percept\setup.ps1`.
2. **Browser phone** (`phone.html`): speech or typing, English or German, no accounts. Works on any phone through the tunnel. Fallback if LiveKit or Mazed has trouble.
3. **Any voice platform**: POST `/turn` with `caller` and `text`, or MCP at `/mcp` (tool `rollcall_turn`). `rollcall-openapi.json` describes `/turn`. `mazed-agent.txt` is the agent prompt for such platforms.

## Test it
- `node simulate.mjs`: 123 test disasters (Vienna 57, festival 16, backup town 50), with perfect understanding and with the word rules.
- `node proof.mjs`: the proof score. With `XAI_API_KEY`, Grok plays the callers (messy, partly German speech) and Grok is the brain. Without it: word rules + generated messy speech. Writes `proof.html` and `proof-latest.json` (shown on the screen).
- `node proof.mjs --live http://127.0.0.1:8788 --callers 20`: 20 callers at once against the running server.
- `node qr.mjs --test`: QR encoder self-test.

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
