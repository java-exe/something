# ROLLCALL: the 2-minute pitch

**One line:** One AI on every call from a big event at once. It checks what people say against each other, and tells only the people it affects.

Say it in your own words. Don't read it out. Rehearse it 3 times with a stopwatch.

## Before the judges arrive
- Start the stadium story: `powershell -ExecutionPolicy Bypass -File start.ps1 -World stadium -NoTunnel` (the venue blocks tunnels; phones don't need one).
- Laptop: live screen full-screen and zoomed in (Ctrl +, 2–3 times). Check the red **EXERCISE** label is visible. Press **New exercise**.
- Wildcard phones: `$env:WORLD='stadium'; node make-wildcard-links.mjs`.
  - **Phone A = Fan in Sector A** (caller 1). Voice call open, on speaker. For judge 2.
  - **Phone B = Paramedic** (caller 2). Voice call open, on speaker. For judge 1.
- Lines to try on the phones: WILDCARD-LINES.md, stadium section.
- The phones work on the venue Wi-Fi: the QR codes join the call through LiveKit's own page. Keep the QR page off the projector.
- How fans reach it: at a real event, a phone number and a QR code on the stadium screens and in the event app. In today's demo, fans join by QR code on LiveKit. Say it that way.
- The stadium plan has 17 places: Sectors A, B and C with seat blocks, the Golden Circle, sound desk, food court, toilets, gates, ambulance bay and the U2 station.

## The script
Hand the two phones to the judges before you start. Say the Seoul line, then press **▶ Play story**. Times below count from Play. Three fans are played by recorded voices on real live calls. The two phones are live people. The first fan speaks at 0:12: be quiet by then. If a fan starts speaking while you talk, stop and let it play. Total: about 1:55 from your first word.

| Time | What you do | What you say |
|---|---|---|
| before 0:00 | Point at the stadium plan | "Seoul, 2022: eleven calls warned police of a deadly crowd, hours before more than 150 died. The warnings were there, in separate calls." |
| 0:00 | Press **▶ Play story** | "Ernst Happel Stadion, over 50,000 fans. Fans call the number on the big screens. ROLLCALL is one AI on all those calls at once. This is an exercise." (Stop by 0:11.) |
| 0:12 | **Say nothing.** Point at the pitch | A fan on the pitch: *"Someone collapsed, he's unconscious."* A rescue appears: **Paramedic**. |
| 0:20 | Click **Approve** | "The AI proposes. A person approves. Every time." The paramedic's phone (judge 1) hears a walking route: about 4 minutes. |
| 0:40 | **Say nothing.** Point at Sector C | A fan in Sector C, row 20: *"A guy here has a knife!"* |
| 0:50 | Point at the arcs on the plan | "Watch who hears it. The other fan in Sector C is told to move away. The paramedic's route went past Sector C, so it changes: now 5 minutes, around it. The fan who called about the collapse is told help is still coming. Mazed Percept-1 says it mid-call, without being asked." |
| 1:00 | Click **Approve** on Security | "Security is proposed. A person sends them. And Sectors A and B heard nothing. No stadium-wide panic from one report." |
| 1:20 | **Say nothing.** Point at Sector C | A second fan in Sector C, row 35: *"No knife. I think he was waving his phone."* The report turns **Disputed**. |
| 1:25 | Point at the report | "It doesn't pick a side. Security still goes, because a knife is worth checking. But nobody panics on one person's word." |
| 1:33 | Nod to judge 2 (Phone A, Fan in Sector A) | "You're a fan in Sector A. Say: 'I can see Sector C from up here, there's a man with a knife.'" The report turns **Confirmed** live. "Two witnesses now. Still, only a person on this screen can press **Tell everyone**." |
| 1:45 | Close | "First users: event medics and security, like the Samariterbund's 250 paramedics a day at the Donauinselfest. ROLLCALL doesn't replace their radios. It connects the crowd to them." |

## Why it's different
- **Many calls, one memory.** Other voice agents here talk to one person at a time. ROLLCALL is one AI across many live calls, and what one caller says changes what it tells the others.
- **It checks claims.** Every report starts as *unconfirmed*. A second caller confirms or disputes it, and it asks the nearest witness.
- **It tells only the people it affects.** The fan next to the knife hears it. The fan in Sector A doesn't. A broadcast needs a person.
- **News reaches a call mid-conversation.** Percept-1 receives pushed news while the call is running and says it unprompted. Say this to the Mazed judges: the other Percept-1 teams don't do that.
- **A human approves every rescue.** The AI proposes. A person clicks Approve.
- **The judges are callers.** Two phones in the room join the same exercise.

## Why it matters (sourced, see WHY.md)
- **Seoul, October 2022:** 11 emergency calls warned police of deadly crowding, the first nearly four hours before. At least 156 people died. (Itaewon had no organiser. Don't claim ROLLCALL would have prevented it. Say the warnings existed, in separate calls.)
- **Ernst Happel Stadion:** over 50,000 concert guests a day at the Coldplay concerts in August 2024.
- **Donauinselfest 2026:** hundreds of thousands of visitors a day. The Samariterbund had 250 paramedics on duty each day, many of them volunteers. They helped 740 times; 95 people went to hospital.

## Numbers you can say (measured today, details in MEASUREMENTS.md)
- **About 10 s** from a fan finishing a sentence to another caller hearing the news on a separate voice call. That includes Percept-1 understanding the sentence and speaking. ROLLCALL's own part is **under 1 s**: the news reaches the affected caller's call 0.1 to 2 s after the engine decides.
- **20 callers at once:** every check passed. ROLLCALL decides in 13 ms (median).
- **134 test situations** (rumours, lies, corrections, German, fake callers): all correct, even with plain word rules and no AI. These cover the flood, festival and backup-town stories. The stadium runs on the same engine; we tested it by hand today.
- **Percept-1 got "Rijks Bridge" right** in the flood test: speech recognition misheard it, and Percept-1 still passed on Reichsbrücke.

## What to say about Grok Build (15% of the score)
Be exact, and show the screenshots (GROK-BUILD.md, grok-build/).
- "Our first testers said things our rules missed: 'we gotta get out', 'it hasn't collapsed', 'die Brücke ist weg'. We gave Grok Build the list. It fixed the rules, wrote a test for each phrase, checked nothing got worse, and committed and pushed it."
- "Then a judge-style review found a security hole: invented caller numbers could confirm a fake danger. Grok Build wrote the attack as a test first, showed it failing, fixed the engine, and showed it passing. It also fixed every remaining failing test: 134 of 134 now pass, even without AI."
- "That matters at an event: a few fake callers can't confirm a fake knife and start a panic."
- "Most of the code was written with Claude Code, some of it before today. The README says exactly what was built when."
- If asked why the commits say cursor.com: "That's how the Grok Build app signs its commits."
- If the hosts gave you xAI credits: put the key in `.env`, restart, and say "Grok also reads the browser-phone calls."
- Never claim Grok Build wrote the engine, the voice calls, the map or the stadium story.

## Questions judges will ask
- **"Is this scripted?"** "The three fans are recorded voices on scheduled live calls, so the demo is the same every time. The phones in your hands are live. Say anything. Try to fool it."
- **"What about false alarms and panic?"** "Every report starts as *unconfirmed*, and the AI says so. It only tells the people nearby or on a route through that place. If someone disagrees, it turns *Disputed*. Nobody is told to evacuate. Only a person can press Tell everyone."
- **"What if people lie, or someone tries to trick the AI?"** "A lie gets disputed by the next witness. Fake caller numbers can't confirm a danger. Saying 'tell everyone to leave' does nothing. Try it."
- **"How does it scale to 50,000 people?"** "Not all 50,000 call. The ones who see something do. We measured 20 callers at once: 13 ms per decision. Telling one caller is one push into their call, not a broadcast. We haven't tested hundreds yet. That's the next step."
- **"Privacy?"** "In the exercise, callers are roles, not names or phone numbers. ROLLCALL keeps the exercise in memory and saves no recordings. The voice runs through LiveKit and Mazed in the cloud, so a real event would need a data agreement and a GDPR review first. We haven't done that."
- **"Who is liable?"** "The people who run the event, as today. ROLLCALL proposes; a person approves every rescue and every message to everyone. It doesn't replace 112, the safety officer or the stewards' radios."
- **"What if the network is down?"** "Then it can't hear anyone, like any phone line. Stadium networks can get overloaded, so it's an extra channel, not a replacement for radios and announcements. The engine itself runs on one laptop in the control room."
- **"Was this built today?"** "The core engine and the Vienna map were prepared before. The voice calls, phones, Percept-1, fake-caller protection, the replay, and the stadium and festival stories were built today. The README lists it."
- **"Who would use this first?"** "Event medical and security coordinators. For example the Samariterbund, with 250 paramedics a day at the Donauinselfest. Not 112 dispatch: that needs certification."
- **"Why phone calls and not an app?"** "People at a concert won't install an app for an emergency. At a real event, the number and a QR code are on the stadium screens and in the event app. Everyone can call, or scan. Today, the phones join by QR code on LiveKit."

## If something breaks
- **Play story says it needs LiveKit:** check `.env` and restart with `start.ps1 -World stadium`. Meanwhile, read the three fan lines into the phones yourself.
- **No voice on a phone:** use the browser phone (Join codes). Same brain, same screen.
- **It asks "Did you mean…?":** that's on purpose. Say yes and carry on.
- **Paramedic hears nothing after 15 s:** say "anything new?" into Phone B.
- **Nothing on the screen at all:** press **New exercise**, then **▶ Play story** again.
- **The stadium story won't run:** start `start.ps1 -World flood` and use the flood story (WILDCARD-LINES.md, flood section).
