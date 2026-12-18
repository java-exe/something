"""One silent caller who stays on the line and prints what their AI says, with timestamps.
Usage: python fake_listen.py <join.json> <seconds>"""
import asyncio, json, sys, time
from livekit import rtc

T0 = time.time()

async def main(join_file, seconds):
    j = json.load(open(join_file))
    room = rtc.Room()
    seen = set()
    async def on_text(reader):
        text = (await reader.read_all()).strip()
        if text and text not in seen:
            seen.add(text)
            print(f"{time.time() - T0:5.1f}s AI says: {text}", flush=True)
    room.register_text_stream_handler("lk.transcription", lambda reader, who: asyncio.create_task(on_text(reader)))
    await room.connect(j["url"], j["token"])
    src = rtc.AudioSource(48000, 1)
    await room.local_participant.publish_track(rtc.LocalAudioTrack.create_audio_track("mic", src),
                                               rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
    frame = rtc.AudioFrame(b"\0" * 960, 48000, 1, 480)
    for _ in range(int(float(seconds) * 100)):
        await src.capture_frame(frame)
    await room.disconnect()

asyncio.run(main(sys.argv[1], sys.argv[2]))
