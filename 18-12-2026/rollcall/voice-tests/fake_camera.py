"""A fake caller who turns on the camera: publishes a still picture as video, says a WAV line, and prints what the AI says.
Usage: python fake_camera.py <join.json> <picture.bmp (24-bit)> <line.wav>"""
import asyncio, json, struct, sys, time, wave
from livekit import rtc

T0 = time.time()

def read_bmp(path):
    data = open(path, "rb").read()
    offset, = struct.unpack_from("<I", data, 10)
    w, h = struct.unpack_from("<ii", data, 18)
    row = (w * 3 + 3) & ~3
    out = bytearray(w * abs(h) * 4)
    for y in range(abs(h)):
        src = offset + (abs(h) - 1 - y if h > 0 else y) * row
        for x in range(w):
            b, g, r = data[src + x * 3: src + x * 3 + 3]
            i = (y * w + x) * 4
            out[i:i + 4] = bytes((r, g, b, 255))
    return w, abs(h), bytes(out)

async def main(join_file, picture, wav_file):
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
    audio = rtc.AudioSource(48000, 1)
    await room.local_participant.publish_track(rtc.LocalAudioTrack.create_audio_track("mic", audio),
                                               rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
    w, h, rgba = read_bmp(picture)
    video = rtc.VideoSource(w, h)
    await room.local_participant.publish_track(rtc.LocalVideoTrack.create_video_track("camera", video),
                                               rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_CAMERA))
    frame = rtc.VideoFrame(w, h, rtc.VideoBufferType.RGBA, rgba)

    async def camera():
        while True:
            video.capture_frame(frame)
            await asyncio.sleep(1 / 10)
    cam = asyncio.create_task(camera())
    silence = rtc.AudioFrame(b"\0" * 960, 48000, 1, 480)
    async def quiet(seconds):
        for _ in range(int(seconds * 100)):
            await audio.capture_frame(silence)
    await quiet(13)
    print(f"{time.time() - T0:5.1f}s caller starts speaking", flush=True)
    data = wave.open(wav_file, "rb").readframes(10 ** 9)
    for i in range(0, len(data), 960):
        await audio.capture_frame(rtc.AudioFrame(data[i:i + 960].ljust(960, b"\0"), 48000, 1, 480))
    await quiet(30)
    cam.cancel()
    await room.disconnect()

asyncio.run(main(*sys.argv[1:4]))
