"""Narration for the remote-judging demo video (Kokoro, local). Writes voice-tests/lines/narration/*.wav.
Usage: python make_narration.py"""
from pathlib import Path
import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

HERE = Path(__file__).resolve().parent
OUT = HERE / "lines" / "narration"
OUT.mkdir(parents=True, exist_ok=True)
tts = Kokoro(str(HERE / "kokoro" / "kokoro-v1.0.int8.onnx"), str(HERE / "kokoro" / "voices-v1.0.bin"))
VOICE = "am_michael"
LINES = {
    "n1": "Seoul, 2022. Eleven calls warned the police about a deadly crowd, hours before more than one hundred and fifty people died. The warnings were there. They were spread over separate calls.",
    "n2": "This is ROLLCALL: one AI on many phone calls at once. It checks what callers say against each other, tells only the people a report affects, and a person approves every rescue. Here it is, recorded live, on a concert night in the Ernst Happel Stadion. It's an exercise.",
    "n3": "Three fans, on three separate live calls with Mazed Percept-1. The knife report reached only the people in Sector C, and the paramedic, who was sent around it. When fans disagreed, ROLLCALL didn't pick a side. A person decides.",
    "n4": "Built in one day with Grok Build and Claude Code, and tested: made-up callers can't confirm a fake knife, and nobody can make it tell the whole stadium to leave. ROLLCALL connects the crowd to the people who help them.",
}


def to48k(samples, rate):
    t = np.arange(0, len(samples) * 48000 // rate) * rate / 48000
    out = np.interp(t, np.arange(len(samples)), samples)
    return (out / max(1e-6, float(np.max(np.abs(out)))) * 0.85 * 32767).astype(np.int16)


for name, text in LINES.items():
    samples, rate = tts.create(text, voice=VOICE, speed=1.02, lang="en-us")
    pcm = np.concatenate([np.zeros(7200, np.int16), to48k(samples, rate), np.zeros(9600, np.int16)])
    sf.write(OUT / f"{name}.wav", pcm, 48000, subtype="PCM_16")
    print(f"{name}.wav {len(pcm) / 48000:.1f} s")
