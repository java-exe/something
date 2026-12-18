"""Runs a scripted multi-call story on the live system and records what callers hear.

Each step: (seconds after start, caller, wav file). Every caller joins its own Percept-1 call at the start.
For each caller we record the AI's voice to <out>/ai_<caller>.wav and log when it started, and we write
events.json with what each caller said and what each AI said (from LiveKit transcriptions), with wall-clock times.
Usage: python record_calls.py <out dir> <seconds> <join_dir> <caller:wav:at> [<caller:wav:at> ...]"""
import asyncio, json, os, sys, time, wave
from livekit import rtc

SILENCE = rtc.AudioFrame(b"\0" * 960, 48000, 1, 480)


async def run_caller(caller, join_file, out, steps, seconds, events, t0):
    j = json.load(open(join_file))
    room = rtc.Room()
    seen = set()

    async def on_text(reader):
        text = (await reader.read_all()).strip()
        if text and text not in seen and not any(text != s and s.startswith(text) for s in seen):
            seen.add(text)
            events.append({"at": time.time(), "caller": caller, "who": "ai", "text": text})

    room.register_text_stream_handler("lk.transcription", lambda reader, who: asyncio.create_task(on_text(reader)))
    recorders = []

    def on_track(track, pub, participant):
        if track.kind != rtc.TrackKind.KIND_AUDIO:
            return
        path = os.path.join(out, f"ai_{caller}_{participant.identity}.wav")
        recorders.append(asyncio.create_task(record(track, path)))

    async def record(track, path):
        w = wave.open(path, "wb")
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(48000)
        started = None
        try:
            async for ev in rtc.AudioStream(track, sample_rate=48000, num_channels=1):
                if started is None:
                    started = time.time()
                    events.append({"at": started, "caller": caller, "who": "track", "file": os.path.basename(path)})
                w.writeframes(bytes(ev.frame.data))
        finally:
            w.close()

    room.on("track_subscribed", on_track)
    await room.connect(j["url"], j["token"])
    src = rtc.AudioSource(48000, 1)
    await room.local_participant.publish_track(rtc.LocalAudioTrack.create_audio_track("mic", src),
                                               rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
    pending = sorted(steps)
    while time.time() - t0 < seconds:
        if pending and time.time() - t0 >= pending[0][0]:
            at, wav_file, text = pending.pop(0)
            events.append({"at": time.time(), "caller": caller, "who": "caller", "text": text})
            data = wave.open(wav_file, "rb").readframes(10 ** 9)
            for i in range(0, len(data), 960):
                await src.capture_frame(rtc.AudioFrame(data[i:i + 960].ljust(960, b"\0"), 48000, 1, 480))
        else:
            await src.capture_frame(SILENCE)
    await room.disconnect()
    for r in recorders:
        r.cancel()


async def main():
    out, seconds, join_dir = sys.argv[1], float(sys.argv[2]), sys.argv[3]
    os.makedirs(out, exist_ok=True)
    plan = {}
    for arg in sys.argv[4:]:
        caller, wav_file, at, text = arg.split("|")
        plan.setdefault(caller, []).append((float(at), wav_file, text))
    events = []
    t0 = time.time()
    events.append({"at": t0, "who": "start"})
    await asyncio.gather(*(run_caller(c, os.path.join(join_dir, f"join{c}.json"), out, s, seconds, events, t0)
                           for c, s in plan.items()))
    json.dump(sorted(events, key=lambda e: e["at"]), open(os.path.join(out, "events.json"), "w"), indent=1)
    print(f"done, {len(events)} events")


asyncio.run(main())
