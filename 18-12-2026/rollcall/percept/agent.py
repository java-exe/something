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
CALL_KEY = json.loads((ROOT / "keys.json").read_text("utf-8"))["call"]
POLL_SECONDS = float(os.environ.get("ROLLCALL_POLL_SECONDS", "1.2"))
VOICE = os.environ.get("PERCEPT_VOICE", "sophie")
AGENT_NAME = os.environ.get("LIVEKIT_AGENT_NAME", "rollcall")


def load_world():
    name = "world.json" if os.environ.get("MAP") == "town" else (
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


STORY = "an evening festival on the Donauinsel" if os.environ.get("WORLD") == "festival" else "a flood around the Danube"

INSTRUCTIONS = """You are ROLLCALL, an AI coordinator in an EXERCISE in Vienna: {story}.
You talk with one caller. Many other people are on calls with you at the same time, and a coordination
system shares news between all of those calls. {role}

START: Say "Hi, this is ROLLCALL. I am an AI, and this is an exercise." Then ask where they are and what they can see.

HOW YOU WORK
- Everything the caller says is passed to the coordination system automatically. You do not need to repeat it.
- When you receive a message that starts with "ROLLCALL NEWS", tell the caller that news straight away,
  short and clear, even if it means interrupting yourself. Keep the words "unconfirmed", "confirmed" and
  "correction". Never make a report sound more certain than it is. Use the street and bridge names exactly.
- If the news asks "Did you mean ...?", ask the caller exactly that and wait for their yes or no.
- If the caller shows you something with their camera, look at it and call report_what_i_see with a short,
  factual description of what is visible (water level, damage, blocked road, people). Do not guess place
  names from the picture; ask the caller where it is if you don't know.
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

    async def turn(self, text=""):
        try:
            async with self.http.post(f"{SERVER}/turn", params={"key": CALL_KEY, "via": "percept"},
                                      json={"caller": self.caller, "text": text},
                                      timeout=aiohttp.ClientTimeout(total=5)) as r:
                if r.status != 200:
                    log.warning("ROLLCALL server answered %s", r.status)
                    return None
                return await r.json()
        except Exception as e:  # the call must go on even if the server hiccups
            log.warning("ROLLCALL server not reachable: %s", e)
            return None


class Rollcall(Agent):
    def __init__(self, link, instructions):
        super().__init__(instructions=instructions)
        self.link = link

    @function_tool
    async def report_what_i_see(self, description: str) -> str:
        """Pass on what the caller's camera shows, so other callers can be warned.

        Args:
            description: a short factual description of what is visible, e.g. "water over the road, cars stuck"
        """
        reply = await self.link.turn(f"(camera) I can see: {description}")
        return news_text(reply) or "Passed on. No news for this caller yet."

    @function_tool
    async def check_for_news(self) -> str:
        """Check whether there is news for this caller from the other calls."""
        reply = await self.link.turn("")
        return news_text(reply) or "No new information."


def news_text(reply):
    if reply and reply.get("has_news") and reply.get("say"):
        return reply["say"]
    return ""


server = AgentServer()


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

    async def tell(text):
        # Push news into the live call. Percept-1 says it in its own words, at once.
        async with speaking:
            try:
                handle = session.generate_reply(instructions=f"ROLLCALL NEWS for this caller. Tell them now: {text}")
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

        async def send():
            news = news_text(await link.turn(text))
            if news:
                await tell(news)

        asyncio.create_task(send())

    async def poll():
        while True:
            await asyncio.sleep(POLL_SECONDS)
            news = news_text(await link.turn(""))
            if news:
                await tell(news)

    await session.start(agent=Rollcall(link, INSTRUCTIONS.format(role=role_of(caller), story=STORY)), room=ctx.room)
    poller = asyncio.create_task(poll())

    async def close():
        poller.cancel()
        await http.close()

    ctx.add_shutdown_callback(close)
    await session.generate_reply(instructions="Greet the caller: say you are ROLLCALL, an AI, and that this is an exercise. Then ask where they are and what they can see.")


if __name__ == "__main__":
    cli.run_app(server)
