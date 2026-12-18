"""Two fake callers at once. The listener stays on the line; the reporter speaks a WAV after the greeting.
Prints, with timestamps, everything the listener's AI says (from LiveKit transcriptions).
Usage: python fake_pair.py <listener_join.json> <reporter_join.json> <reporter.wav>"""
import asyncio, json, sys, time, wave
from livekit import rtc

T0 = time.time()
def stamp():
    return f"{time.time() - T0:5.1f}s"

async def join(join_file, label):
    j = json.load(open(join_file))
    room = rtc.Room()
    async def on_text(reader, who):
        text = await reader.read_all()
        if text.strip():
            print(f"{stamp()} [{label} hears] {text.strip()}", flush=True)
    room.register_text_stream_handler("lk.transcription", lambda reader, who: asyncio.create_task(on_text(reader, who)))
    await room.connect(j["url"], j["token"])
    src = rtc.AudioSource(48000, 1)
    await room.local_participant.publish_track(rtc.LocalAudioTrack.create_audio_track("mic", src),
                                               rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
    return room, src

SILENCE = rtc.AudioFrame(b"\0" * 960, 48000, 1, 480)

async def quiet(src, seconds):
    for _ in range(int(seconds * 100)):
        await src.capture_frame(SILENCE)

async def speak(src, wav_file):
    w = wave.open(wav_file, "rb")
    data = w.readframes(w.getnframes())
    for i in range(0, len(data), 960):
        await src.capture_frame(rtc.AudioFrame(data[i:i + 960].ljust(960, b"\0"), 48000, 1, 480))

async def main(listener_file, reporter_file, wav_file):
    lroom, lsrc = await join(listener_file, "DRIVER")
    rroom, rsrc = await join(reporter_file, "WITNESS")
    listener = asyncio.create_task(quiet(lsrc, 75))
    await quiet(rsrc, 14)  # greetings
    print(f"{stamp()} WITNESS starts speaking", flush=True)
    await speak(rsrc, wav_file)
    print(f"{stamp()} WITNESS finished speaking", flush=True)
    await quiet(rsrc, 40)
    await listener
    await lroom.disconnect(); await rroom.disconnect()

asyncio.run(main(*sys.argv[1:4]))
