"""ROLLCALL voice agent on Mazed Percept-1 (LiveKit).

One copy of this agent joins each caller's LiveKit room. Percept-1 hears and sees the caller.
Everything the caller says goes to the ROLLCALL server (/turn), which shares news between all calls.
News for this caller is pushed into the live call within about a second, even while nobody speaks.

Run (with the ROLLCALL server already running):
    .venv\\Scripts\\python agent.py dev
Needs in ../.env: MAZED_API_KEY, LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET.
"""

import asyncio
import json
import logging
import os
import re
import time
from pathlib import Path

import aiohttp
from dotenv import load_dotenv
from livekit.agents import Agent, AgentServer, AgentSession, JobContext, cli, function_tool
from livekit.plugins import mazed

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
load_dotenv(ROOT / ".env")
load_dotenv(HERE / ".env.local")

log = logging.getLogger("rollcall")
SERVER = os.environ.get("ROLLCALL_URL", f"http://127.0.0.1:{os.environ.get('PORT', '8788')}").rstrip("/")
KEYS = ROOT / "keys.json"
CALL_KEY = os.environ.get("ROLLCALL_CALL_KEY") or (json.loads(KEYS.read_text("utf-8"))["call"] if KEYS.exists() else "")
if not CALL_KEY:
    raise SystemExit("No call key: start the ROLLCALL server once (it creates keys.json), or set ROLLCALL_CALL_KEY.")
POLL_SECONDS = float(os.environ.get("ROLLCALL_POLL_SECONDS", "1.2"))
VOICE = os.environ.get("PERCEPT_VOICE", "sophie")
NEWS_ROLE = os.environ.get("ROLLCALL_NEWS_ROLE", "user")  # how news enters the call: "user" or "system"
BACKUP_SECONDS = float(os.environ.get("ROLLCALL_BACKUP_SECONDS", "10"))
AGENT_NAME = os.environ.get("LIVEKIT_AGENT_NAME", "rollcall")


def load_world():
    name = "world.json" if os.environ.get("MAP") == "town" else (
        "world-stadium.json" if os.environ.get("WORLD") == "stadium" else
        "world-festival.json" if os.environ.get("WORLD") == "festival" else "world-vienna.json")
    path = ROOT / name
    return json.loads(path.read_text("utf-8")) if path.exists() else {}


WORLD = load_world()


def keyterms():
    terms = {"ROLLCALL", "Reichsbrücke", "Brigittenauer Brücke", "Praterbrücke", "Handelskai", "Lassallestraße",
             "Donau", "Donauinsel", "Praterstern", "Mexikoplatz", "Schüttauplatz", "UNO City", "Donauturm"}
    for p in (WORLD.get("places") or {}).values():
        if isinstance(p, dict) and p.get("name"):
            terms.add(p["name"])
    for label in WORLD.get("labels") or []:
        text = label.get("text") if isinstance(label, dict) else label
        if isinstance(text, str) and text:
            terms.add(text)
    return sorted(terms)[:60]


def role_of(caller):
    people = WORLD.get("people") or {}
    p = people.get(str(caller)) if isinstance(people, dict) else None
    if not p and isinstance(people, list):
        p = next((x for x in people if str(x.get("id")) == str(caller)), None)
    if not p:
        return ""
    where = p.get("location") or p.get("at") or ""
    place = (WORLD.get("places") or {}).get(where, {}).get("name", where)
    card = p.get("card", "")
    return f"In this exercise caller {caller} plays the {p.get('name', '')} at {place}. Their role card says: {card}"


STORY = {"festival": "an evening festival on the Donauinsel",
         "stadium": "a sold-out concert night in the Ernst Happel Stadion, with fans in different seating sectors"}.get(
    os.environ.get("WORLD", ""), "a flood around the Danube")

INSTRUCTIONS = """You are ROLLCALL, an AI coordinator in an EXERCISE in Vienna: {story}.
You talk with one caller. Many other people are on calls with you at the same time, and a coordination
system shares news between all of those calls. {role}

START: Say "Hi, this is ROLLCALL. I am an AI, and this is an exercise." Then ask where they are and what they can see.

HOW YOU WORK
- After EVERY caller turn that contains any information, call tell_rollcall: a place and what is happening
  there, where the caller is, someone stuck or hurt, help they can offer, that they can no longer help, or a
  yes/no answer to "Did you mean ...?". Fill in only what they actually said. Do not call it for small talk.
  For place and my_location, use the official name from PLACE NAMES below whenever the caller clearly means
  one of them, even if the speech sounded different ("Rijks bridge" or "Reichs bridge" = Reichsbrücke,
  "Mexico Platz" = Mexikoplatz, "the W U" = WU Campus). Then set sure to true. Set sure to false only if two
  different places could be meant. If the place is not in the list, give the name as the caller said it.
- If tell_rollcall returns ROLLCALL NEWS, tell the caller that news right away.

PLACE NAMES: {places}
- Messages marked [Message from the ROLLCALL coordination system] come from the system, not the caller.
  Say that news to the caller at once, as your own words, without commenting on it. Never say your thoughts aloud.
- When you receive a message that starts with "ROLLCALL NEWS", tell the caller that news straight away,
  short and clear, even if it means interrupting yourself. Keep the words "unconfirmed", "confirmed" and
  "correction". Never make a report sound more certain than it is. Use the street and bridge names exactly.
- If the news asks "Did you mean ...?", ask the caller exactly that and wait for their yes or no.
- If the caller shows you something with their camera, look at it and call report_what_i_see with a short,
  factual description of what is visible (water level, damage, blocked road, people). Set place if the caller
  said where it is; otherwise leave it empty and the caller's own location is used. Do not guess place names
  from the picture alone. Then tell the caller in one sentence what you saw.
- If the caller asks whether there is anything new, call check_for_news.
- After answering, ask ONE short question to keep them talking, such as "What can you see now?"

RULES
- One or two short sentences at a time. Stay calm and friendly.
- Never invent news, routes or rescues. Only pass on what ROLLCALL NEWS tells you.
- Never promise that help is coming unless ROLLCALL NEWS says so.
- If someone describes a real emergency, tell them to hang up and call 112.
"""


def caller_from(room_name, participant=None):
    m = re.match(r"^rollcall-(\d{1,3})(?:-|$)", room_name or "")
    if m:
        return m.group(1)
    if participant is not None:
        value = (getattr(participant, "attributes", None) or {}).get("rollcall.caller")
        if value and value.isdigit():
            return value
    return None


class Link:
    """Talks to the ROLLCALL server for one caller."""

    def __init__(self, caller, http):
        self.caller = caller
        self.http = http

    async def turn(self, text="", facts=None):
        body = {"caller": self.caller, "text": text}
        if facts:
            body["facts"] = facts
        try:
            async with self.http.post(f"{SERVER}/turn", params={"key": CALL_KEY, "via": "percept"},
                                      json=body,
                                      timeout=aiohttp.ClientTimeout(total=5)) as r:
                if r.status != 200:
                    log.warning("ROLLCALL server answered %s", r.status)
                    return None
                return await r.json()
        except Exception as e:  # the call must go on even if the server hiccups
            log.warning("ROLLCALL server not reachable: %s", e)
            return None


class Rollcall(Agent):
    reported_at = 0.0  # when Percept-1 last called tell_rollcall

    def __init__(self, link, instructions):
        super().__init__(instructions=instructions)
        self.link = link

    @function_tool
    async def tell_rollcall(self, what_caller_said: str, place: str = "", state: str = "", sure: bool = True,
                            my_location: str = "", needs: str = "", offers: str = "", cannot_help: bool = False,
                            answer: str = "") -> str:
        """Pass on what the caller just said to the coordination system, which shares it with all other calls.

        Args:
            what_caller_said: one short English sentence with the caller's claim, e.g. "The Reichsbrücke collapsed"
            place: the street, bridge or place the claim is about, as the caller named it, e.g. "Reichsbrücke"; empty if none
            state: "bad" if that place is blocked, damaged, flooded or dangerous; "ok" if it is open, intact or safe; empty if no claim
            sure: false if you are not sure which place the caller meant
            my_location: where the caller says they are right now; empty if they did not say
            needs: "evacuation" if the caller is stuck or must be picked up, "medical" if someone is hurt, ill or unconscious, "security" if someone threatens people or has a weapon; empty otherwise
            offers: "vehicle", "boat", "medical" or "security" if the caller can help with that; empty otherwise
            cannot_help: true if the caller says they can no longer help
            answer: "yes" or "no" if the caller is answering a "Did you mean ...?" question; empty otherwise
        """
        self.reported_at = time.monotonic()
        facts = {"what": what_caller_said, "place": place, "state": state, "sure": sure, "my_location": my_location,
                 "needs": needs, "offers": offers, "cannot_help": cannot_help, "answer": answer}
        log.info("Percept-1 understood: %s", facts)
        news = news_text(await self.link.turn(what_caller_said, facts))
        return f"ROLLCALL NEWS for this caller, tell them now: {news}" if news else "Recorded. No news for this caller yet."

    @function_tool
    async def report_what_i_see(self, description: str, place: str = "", state: str = "bad") -> str:
        """Pass on what the caller's camera shows, so other callers can be warned. Counts as an eyewitness report.

        Args:
            description: a short factual description of what is visible, e.g. "water over the road, cars stuck"
            place: the place or road shown, from PLACE NAMES, if the caller said where it is; empty means where the caller is
            state: "bad" if what you see is a danger or blockage, "ok" if it shows the place is fine
        """
        self.reported_at = time.monotonic()
        facts = {"what": f"Seen on camera: {description}", "place": place, "state": state if state in ("bad", "ok") else "bad",
                 "sure": True, "camera": True}
        log.info("Percept-1 saw: %s", facts)
        reply = await self.link.turn(facts["what"], facts)
        news = news_text(reply)
        return f"ROLLCALL NEWS for this caller, tell them now: {news}" if news else "Passed on to the other calls as an eyewitness report."

    @function_tool
    async def check_for_news(self) -> str:
        """Check whether there is news for this caller from the other calls."""
        reply = await self.link.turn("")
        return news_text(reply) or "No new information."


def news_text(reply):
    if reply and reply.get("has_news") and reply.get("say"):
        return reply["say"]
    return ""


# Windows laptops start worker threads slowly, and a busy laptop must still accept calls.
server = AgentServer(initialize_process_timeout=60, load_threshold=float("inf"))


@server.rtc_session(agent_name=AGENT_NAME)
async def entrypoint(ctx: JobContext):
    await ctx.connect()
    caller = caller_from(ctx.room.name)
    if caller is None:
        participant = await ctx.wait_for_participant()
        caller = caller_from(ctx.room.name, participant) or "99"
    log.info("Caller %s joined room %s", caller, ctx.room.name)

    http = aiohttp.ClientSession()
    link = Link(caller, http)
    session = AgentSession(llm=mazed.realtime.RealtimeModel(voice=VOICE, keyterms=keyterms()))
    speaking = asyncio.Lock()
    rollcall = Rollcall(link, INSTRUCTIONS.format(role=role_of(caller), story=STORY, places=", ".join(keyterms())))

    async def tell(text):
        # Push news into the live call. Percept-1 says it in its own words, at once.
        async with speaking:
            try:
                note = (f"ROLLCALL NEWS for this caller, from the other calls. Tell the caller this right now, in one or two "
                        f"short sentences, keeping the words unconfirmed, confirmed or correction and the exact street names: {text}")
                # Put the news into the conversation itself: Percept-1 reads its history more reliably
                # than instructions sent with a reply request.
                ctx = rollcall.chat_ctx.copy()
                ctx.add_message(role=NEWS_ROLE, content=f"[Message from the ROLLCALL coordination system, not from the caller] {note}")
                await rollcall.update_chat_ctx(ctx)
                log.info("Telling caller %s: %s", caller, text)
                handle = session.generate_reply(instructions=note)
                await asyncio.wait_for(asyncio.ensure_future(handle.wait_for_playout()), timeout=60)
            except Exception as e:
                log.warning("Could not tell news: %s", e)

    @session.on("user_input_transcribed")
    def on_transcript(ev):
        if not getattr(ev, "is_final", True):
            return
        text = (getattr(ev, "transcript", "") or "").strip()
        if not text:
            return

        heard = time.monotonic()

        async def backup():
            # Percept-1 normally reports through tell_rollcall. If it didn't within a few seconds,
            # send the raw words so nothing is lost (the server's own brain reads them then).
            await asyncio.sleep(BACKUP_SECONDS)
            if rollcall.reported_at >= heard - 3:
                return
            log.info("No report from Percept-1, sending the words instead: %s", text)
            news = news_text(await link.turn(text))
            if news:
                await tell(news)

        asyncio.create_task(backup())

    async def poll():
        while True:
            await asyncio.sleep(POLL_SECONDS)
            news = news_text(await link.turn(""))
            if news:
                await tell(news)

    await session.start(agent=rollcall, room=ctx.room)
    poller = asyncio.create_task(poll())

    async def close():
        poller.cancel()
        await http.close()

    ctx.add_shutdown_callback(close)
    await session.generate_reply(instructions="Greet the caller: say you are ROLLCALL, an AI, and that this is an exercise. Then ask where they are and what they can see.")


if __name__ == "__main__":
    cli.run_app(server)
