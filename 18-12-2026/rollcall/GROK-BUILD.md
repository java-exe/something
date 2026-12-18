# How we used Grok Build

Grok Build is xAI's coding agent. We used its desktop app on 18 December 2026, working in this folder, with [AGENTS.md](AGENTS.md) as its instructions.

## What it did
1. **Taught the word rules the phrases real testers used.** Our first testers said things the rules missed, such as "we gotta get out", "it hasn't collapsed" and "die Brücke ist weg". Grok Build added these to `useRules()` in `brain.mjs`:
   - "hasn't collapsed", "has not collapsed", "is still standing", "is open again", "ist wieder offen" mean the place is fine.
   - "ist weg" means it is gone.
   - "we need to get out", "we have to get out", "wir müssen raus" mean the caller needs to be picked up.
2. **Wrote a test for each phrase.** 9 new situations in `scenarios-vienna.mjs` (Vienna went from 57 to 66). It ran `node simulate.mjs` and checked that no earlier result got worse. It did not change `engine.mjs`.
3. **Committed and pushed our work** to GitHub: commits ce32226, c80f0c6 and 56ae156.

## The prompt we gave it
```
Read AGENTS.md first. In brain.mjs, function useRules(), add these missing phrases:
- "hasn't collapsed", "has not collapsed", "is still standing" mean the place is OK (not bad)
- "ist wieder offen", "is open again" mean the place is OK
- "ist weg" means the place is bad (gone)
- "we need to get out", "we have to get out", "wir müssen raus" mean the caller needs evacuation
For each phrase, add one scenario to scenarios-vienna.mjs with the correct expectations.
Do not change engine.mjs and do not weaken existing scenarios.
Run node simulate.mjs and show me the result.
```

## What it reported back
```
Vienna: decisions, with perfect understanding: 66 of 66 correct
Vienna: word-rule fallback, no AI: 65 of 66 correct
Festival: decisions, with perfect understanding: 16 of 16 correct
Festival: word-rule fallback, no AI: 16 of 16 correct
Backup town: decisions, with perfect understanding: 50 of 50 correct
Backup town: word-rule fallback, no AI: 47 of 50 correct
```
> Each phrase has its own scenario in scenarios-vienna.mjs. Vienna went from 57 to 66 because of those nine. … engine.mjs was not changed.

## Round 2: test first, then the fix
After a strict review of the repository, we gave Grok Build three tasks. Each one had to show a failing test first, then fix the cause, then show the whole suite passing.

| Commit | What Grok Build did |
|---|---|
| a6f5cb6 | Fixed the word rules for three failing backup-town cases: North Road blocked, fire at the school, and trouble at the destination. |
| b0fc680 | Made ROLLCALL ask which bridge was meant when the caller never names it, instead of guessing. This was the last failing Vienna case. |
| c2c6766 | **Security fix.** Invented caller numbers could confirm a fake danger. Grok Build first wrote the attack as a test (callers 601–603 back up one witness) and showed it failing. Then it changed `engine.mjs` so callers with no known location can't confirm a danger, and showed the test passing. |

Result: `node simulate.mjs` passes 134 of 134, with and without AI. Commit c2c6766 also carries our own earlier rule that fake callers can't clear a confirmed danger.

## Why the commits say cursor.com
The Grok Build app signs its commits as `Grok Build <cursoragent@cursor.com>`. We didn't choose that address.

## Who did what
Most of ROLLCALL was written with Claude Code, partly before the event (see [README.md](README.md), "What was built when"). Grok Build's part is the work listed above. We'd rather be exact than claim more.

Screenshots of the Grok Build session are in [grok-build/](grok-build/).
