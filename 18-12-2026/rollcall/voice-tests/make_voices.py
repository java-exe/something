"""Makes the demo callers' lines with natural voices (Kokoro, open source, runs locally) as 48 kHz mono WAVs.
Needs voice-tests/kokoro/kokoro-v1.0.int8.onnx and voices-v1.0.bin (see README in that folder).
Usage: python make_voices.py [out dir | festival]   (default voice-tests/lines; festival -> lines/festival)
Spelling is phonetic where English speech gets Vienna names wrong; the callers still say the real places."""
import sys
from pathlib import Path
import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

HERE = Path(__file__).resolve().parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "lines"
OUT.mkdir(parents=True, exist_ok=True)
tts = Kokoro(str(HERE / "kokoro" / "kokoro-v1.0.int8.onnx"), str(HERE / "kokoro" / "voices-v1.0.bin"))

# name: (voice, speed, text)
LINES = {
    "driver": ("am_michael", 1.0, "Hi, it's the van driver. I'm at Prater-shtern, on my way to pick someone up at Shoot-ow-plats."),
    "witness": ("af_heart", 1.08, "Hi! Uh, the big bridge near Mexico Plats... the Rikes bridge... it's gone! It just fell into the river. There are cars in the water!"),
    "resident": ("bf_emma", 0.95, "Um... actually, I'm looking at the Rikes bridge from my window right now. And honestly? It looks totally fine to me."),
    "teacher": ("af_bella", 1.08, "Hello? We're at the W U campus with twenty kids, and we need to get out of here. The water is coming in!"),
    "bus": ("bm_george", 1.0, "Hey there. I've got a bus here at the Millennium Tower. I can drive people, if you need me."),
    "confirm": ("am_michael", 1.0, "Okay, got it. I'll take the Brigittenau bridge instead."),
}


def to48k(samples, rate):
    t = np.arange(0, len(samples) * 48000 // rate) * rate / 48000
    out = np.interp(t, np.arange(len(samples)), samples)
    peak = max(1e-6, float(np.max(np.abs(out))))
    return (out / peak * 0.85 * 32767).astype(np.int16)


# The concert on the Donauinsel (WORLD=festival), written to lines/festival/.
FESTIVAL = {
    "driver": ("am_michael", 1.0, "Hi, it's the shuttle driver. I'm at Mexico Plats, on my way to pick up the guest in the wheelchair at Copa Beach."),
    "guest": ("af_heart", 1.1, "Hi! Oh my god, the storm just blew a lighting tower onto the Rikes bridge! The bridge is blocked, and people are running everywhere!"),
    "staff": ("bm_george", 0.97, "Hello, this is the U-Bahn staff. I'm standing on the Rikes bridge right now, and honestly, it's fine. The cars are moving."),
}
# Concert night in the Ernst Happel Stadion (WORLD=stadium), written to lines/stadium/.
STADIUM = {
    "pitch": ("af_bella", 1.08, "Hi! Someone right next to me just collapsed! He's not moving, I think he's unconscious. We're on the pitch, close to the stage."),
    "knife": ("am_eric", 1.08, "There's a guy here in Sector C, row twenty, and he's got a knife! People are pushing to get away!"),
    "phone": ("bf_emma", 0.97, "Um, I'm in Sector C too, row thirty-five. Honestly, I don't see any knife. I think he was just waving his phone."),
}
if len(sys.argv) > 1 and sys.argv[1] in ("festival", "stadium"):
    LINES, OUT = (FESTIVAL, HERE / "lines" / "festival") if sys.argv[1] == "festival" else (STADIUM, HERE / "lines" / "stadium")
    OUT.mkdir(parents=True, exist_ok=True)
    sys.argv = sys.argv[:1]

only = set(sys.argv[2:])
for name, (voice, speed, text) in LINES.items():
    if only and name not in only:
        continue
    samples, rate = tts.create(text, voice=voice, speed=speed, lang="en-us")
    pcm = np.concatenate([np.zeros(4800, np.int16), to48k(samples, rate), np.zeros(7200, np.int16)])
    sf.write(OUT / f"{name}.wav", pcm, 48000, subtype="PCM_16")
    print(f"{name}.wav  {len(pcm) / 48000:.1f} s  ({voice})")
