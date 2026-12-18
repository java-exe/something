# ROLLCALL: who does what until 18:00

Two people, two jobs. **A** keeps the system running. **B** makes the demo land.
Put your names here: **A =** ______________  **B =** ______________

## Rules so we don't trip over each other
- **Only A edits code and `.env`** and runs the laptop. B never restarts the server during a test.
- **B writes every problem in the bug list at the bottom**: time, caller number, exact sentence said, what happened, what should have happened. A fixes from that list.
- **The admin key stays on A's laptop.** Phones and Mazed only ever get the call key (it's in the QR codes).
- **After 16:30, no new features.** Only fixes for things that break the demo.

## A: system and Mazed (on the laptop)
| By | Task | Done when |
|---|---|---|
| 15:00 | Create a free LiveKit Cloud account and project, make an API key, add `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` to `.env` | 3 lines in `.env` |
| 15:00 | If the event gave a Grok key (`xai-…`), paste it after `XAI_API_KEY=` | Start line says `Brain: Grok` |
| 15:15 | Run `start.ps1`. Check it says `Mazed Percept-1 agent: started` | Live screen open, projected |
| 15:30 | First Percept-1 call from your own phone: Join codes → voice + camera link. If it fails, send Claude the agent log (path is printed at start) | You heard the AI greet you |
| 15:45 | Run `node proof.mjs` with Grok (takes a few minutes, uses some of the $50). Then `node proof.mjs --live http://127.0.0.1:8788` | Real score on the screen badge |
| 16:00 | Full run with B: 3 phones, the Reichsbrücke story from the script | News reached the driver by itself |
| 15:00 | Install **Grok Build** (xAI's coding agent, `x.ai/cli`) and start it in this folder. It reads `AGENTS.md` | `grok` runs here |
| 16:00–17:30 | Fix B's bug list **with Grok Build**, top to bottom. Save a screenshot of each fix it makes for the pitch. Restart only between runs | List cleared, screenshots saved |
| 17:45 | Final restart: fresh tunnel, Join codes ready, **New exercise** pressed | Ready for judges |

**If Percept-1 can't work by 16:15:** stop trying. Demo with the browser phone (same brain, same screen) and tell the Mazed judges what's built in `percept/agent.py`.

## B: demo, testers and pitch (away from the laptop)
| By | Task | Done when |
|---|---|---|
| 15:00 | Ask the hosts: (1) Is code written before 12:00 OK? (2) What and where do we submit, and by when? (3) Can one team enter several prizes? | Answers written here |
| 15:15 | Print `demo-kit.pdf` (6 pages). Cut the 4 core role cards | Cards in hand |
| 15:30 | On an iPhone **and** an Android: scan a QR code, try speaking and typing on the browser phone. iPhone needs Siri/Dictation on for speech | Both work, or bug written down |
| 15:45 | Find 3–5 strangers in the room. Give each a role card and a QR code. Let them improvise, including lying. Write down everything that confused the AI | At least 10 notes in the bug list |
| 16:00 | Full run with A (see A's table) | |
| 16:30 | Learn the 2-minute presenter script (kit page 5) by heart. Open with the moment, not the tech | Said it out loud 3 times |
| 17:00 | Rehearse the whole demo with A, timed, 3 times. At least once on the phone hotspot instead of the venue Wi-Fi | Under 2:30 each time |
| 17:15 | Record a 60–90 s backup video of a working run on a phone, in case the live demo fails at judging | Video saved |
| 17:30 | Submit (text below, video, link if asked) | Confirmation received |

### Submission text (B adapts it)
> **ROLLCALL: one AI on many calls at once.** In a crisis, the person who sees the bridge collapse and the driver heading for it are on different calls. ROLLCALL connects them. Mazed Percept-1 talks with each caller by voice and sees their camera. A shared brain (Grok) turns every sentence into facts, cross-checks reports by asking nearby witnesses, reroutes people live on a real OpenStreetMap map of Vienna, and pushes the news into the other live calls within a second. Rescues need a human click. Tested on 123 scripted disasters, with Grok playing messy, half-German callers: score ___ / ___.

## Together at 18:00 (judging)
- **A** drives the laptop and the screen (New exercise, Mark as wrong, Approve).
- **B** talks: opening line, hands phones to judges, "you can lie", the close and the score.
- Swap only if one of you is clearly better at it after the rehearsals.

## How we score on each criterion
| Criterion | Weight | What to show |
|---|---|---|
| Agent capability | 30% | One AI on many calls at once: cross-checks a lie, asks the nearest witness, reroutes on a real map, pushes news into live calls, sees the camera |
| Usefulness & impact | 25% | Disasters, events, repair crews: anyone coordinating people by phone. Humans approve every rescue |
| Use of Grok Build | 15% | Grok is the brain on every call. Grok Build fixed the bugs found with real testers today (show the screenshots). Be honest about which code was prepared earlier and with what |
| Creativity | 15% | Judges' own phones become callers (QR). "You can lie": it catches you |
| Demo & pitch | 15% | Open with the moment, not the tech. Under 2:30. Backup video ready |

## Answers from the hosts
- Prepared code allowed? 
- Submission (what, where, deadline): 
- Several prizes per team? 

## Bug list (B writes, A fixes)
| Time | Caller | What they said | What happened | Should have | Fixed? |
|---|---|---|---|---|---|
| | | | | | |
