# What we measured on 18 December 2026

All on the live system: a Windows laptop at the venue, LiveKit Cloud, and the Mazed Percept-1 beta.

## One caller's news reaching another live voice call
Two fake callers in two separate Percept-1 calls at the same time (`voice-tests/fake_pair.py`). The "witness" speaks synthesised audio of a messy sentence. The "driver" stays silent and only listens.

Witness, as audio: *"Uh, hi. The big bridge near Mexikoplatz, the Reichs bridge, it's gone. It just fell into the river, there's cars in the water!"*
Speech recognition heard: "The big bridge near Mexico labs, the Rijks Bridge, it's gone."

| Step | Time |
|---|---|
| Witness stops talking | 0 s |
| Percept-1 calls our `tell_rollcall` tool: place **Reichsbrücke** (correct, despite "Rijks Bridge"), state bad, sure | +4.7 s |
| ROLLCALL decides who needs to know and pushes the news into the driver's call | +0.8 s (5.5 s) |
| The driver's AI starts saying it | a few seconds later, about 10 s in total |

What the driver's AI said, unprompted: *"Unconfirmed report: The Reichsbrücke has collapsed and cars are in the water. Change of plan: take Lassallestraße, then Handelskai, then Brigittenauer Brücke, then Tunnel Kaisermühlen, about 17 minutes."*

ROLLCALL's own part is under 1 second. The rest is speech: Percept-1 waits for the caller to finish, and then speaks.

## Messy speech through Percept-1
Four synthesised callers, one after the other (`voice-tests/fake_callers.py`):

| Caller said (audio) | Percept-1 passed on | ROLLCALL did |
|---|---|---|
| "…the Reichs bridge, it's gone…" | Reichsbrücke, bad | Reported, unconfirmed |
| "We're at the W U campus with like twenty kids, and we gotta get out of here" | At WU Campus, needs evacuation | Recorded a pickup |
| "I got a bus here at the Millennium Tower. I can drive people" | At Millennium Tower, offers a vehicle | Proposed the bus for the WU group, waiting for human approval |
| "…the Reichs bridge… honestly, it looks totally fine to me" | Reichsbrücke, ok | Report disputed |

## Many callers at once
`node proof.mjs --live http://127.0.0.1:8788 --callers 20`: 20 callers at once, every check passed. ROLLCALL answered in 13 ms (median), 164 ms at the slowest. The van heard about the collapse 161 ms after it was reported (browser phones, word rules).

## Test situations
`node simulate.mjs` covers 134 situations: rumours, lies, corrections, broken-down vans, German speech, a crowd of callers, fake callers trying to clear a confirmed collapse, and invented caller numbers trying to confirm a fake one.
- With perfect understanding: Vienna 68 of 68, festival 16 of 16, backup town 50 of 50.
- With the simple word rules and no AI: also 68 of 68, 16 of 16 and 50 of 50.

`node proof.mjs` without a Grok key first turns each sentence into generated messy speech (earlier run: 125 of 133). These sentences come from our own script, not from real speech recognition, so treat this as a robustness check, not as accuracy on real callers.

Grok has not been measured: we had no xAI API key at the event.
