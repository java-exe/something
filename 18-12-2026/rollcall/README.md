# ROLLCALL

One AI on many phone calls at once. News from one call changes what it says in the others.

Written before the event (17 December 2026). Only use this code tomorrow if the hosts allow prepared code.

## Run it
1. Copy `.env.example` to `.env` and paste your Grok key in. Without a key, simple word rules are used.
2. `node server.mjs` prints the live screen link and the Mazed address.
3. `cloudflared tunnel --url http://127.0.0.1:8788` gives you the public address for Mazed.
4. Paste `mazed-agent.txt` into the Mazed agent and add the API call: POST `<tunnel>/turn?key=<call key>` with `caller` and `text`.

Keep the admin key private: it can approve rescues. Mazed only needs the call key.

## Test it
- `node simulate.mjs` runs 90 test disasters without AI: 40 in Vienna, 50 in the backup town.
- `node simulate.mjs --grok` also runs them with real Grok. This is the score to show judges.

## Files
| File | What it does |
|---|---|
| `server.mjs` | Takes calls from Mazed, serves the live screen |
| `brain.mjs` | Grok turns a sentence into facts; word rules are the backup |
| `engine.mjs` | Shared memory, routes, cross-checking, approvals, who gets told |
| `screen.html` | Live map and approve buttons |
| `maps.mjs` | Routes, detours and recognising street names |
| `world-vienna.json` | Places and roles in Vienna |
| `vienna-roads.json`, `build-map.mjs` | Streets, bridges, water and parks from OpenStreetMap, and the script that made them |
| `world.json` | The invented backup town. Put `MAP=town` in `.env` to use it |
| `scenarios-vienna.mjs`, `scenarios.mjs`, `simulate.mjs` | The test disasters |
| `make-kit.mjs` | Rebuilds `demo-kit.html` after you change the town |

Map data: © OpenStreetMap contributors, available under the Open Database License. Keep the credit visible on the map.
