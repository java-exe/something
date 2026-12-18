"""Fake callers: join a real ROLLCALL LiveKit room, wait for Percept-1's greeting, then speak a WAV file.
Usage: python fake_callers.py <join.json> <wav> ; join.json has url, token, room from livekit.mjs."""
import asyncio, json, sys, time, wave
from livekit import rtc

async def main(join_file, wav_file):
    j = json.load(open(join_file))
    room = rtc.Room()
    heard = []
    t0 = time.time()
    room.on("track_subscribed", lambda tr, pub, p: heard.append(f"{time.time()-t0:.1f}s audio from {p.identity}"))
    await room.connect(j["url"], j["token"])
    src = rtc.AudioSource(48000, 1)
    await room.local_participant.publish_track(rtc.LocalAudioTrack.create_audio_track("mic", src),
                                               rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
    silence = rtc.AudioFrame(b"\0" * 960, 48000, 1, 480)

    async def quiet(seconds):
        for _ in range(int(seconds * 100)):
            await src.capture_frame(silence)

    # Wait for the agent's voice, then let the greeting finish.
    for _ in range(30):
        if heard:
            break
        await quiet(1)
    await quiet(9)
    w = wave.open(wav_file, "rb")
    data = w.readframes(w.getnframes())
    for i in range(0, len(data), 960):
        chunk = data[i:i + 960].ljust(960, b"\0")
        await src.capture_frame(rtc.AudioFrame(chunk, 48000, 1, 480))
    print(f"{time.time()-t0:.1f}s spoke {wav_file.split(chr(92))[-1]}")
    await quiet(14)  # let Percept-1 answer and report
    print("; ".join(heard))
    await room.disconnect()

asyncio.run(main(sys.argv[1], sys.argv[2]))
