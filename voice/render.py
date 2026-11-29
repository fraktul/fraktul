"""Speak tour narration with Kokoro on MLX, entirely on this Mac.

Reads a job from stdin (built by src/lib/voice.ts, which also decides which steps need speaking):
{"model", "voice", "speed", "out": dir, "render": {"rate", "gap", "cue_gap", "encoder": [ffmpeg options]},
 "manifest": path, "steps": [{"tour", "step", "lines": [{"cue": [box, ...]} | {"caption": text, "speak": text}]}]}.
Each sentence is spoken on its own (cached by content in <out>/cache), so caption and cue times are exact.
Writes <out>/<tour>/<step>.mp3, and {step: {file, duration, cues, captions}} as JSON to job["manifest"].
"""
import hashlib, json, os, subprocess, sys
import numpy as np, soundfile as sf

def main():
    job = json.load(sys.stdin)
    sys.stdout = sys.stderr  # the TTS libraries print progress
    from mlx_audio.tts.utils import load_model
    model = load_model(job["model"])
    voice, speed, out, r = job["voice"], float(job.get("speed", 1.0)), job["out"], job["render"]
    rate, gap, cue_gap = r["rate"], r["gap"], r["cue_gap"]
    lang = "b" if voice.startswith("b") else "a"
    cache = os.path.join(out, "cache")
    os.makedirs(cache, exist_ok=True)
    manifest = {}

    def synth(text):
        key = hashlib.sha256(f"{job['model']}|{voice}|{speed}|{text}".encode()).hexdigest()[:24]
        path = os.path.join(cache, key + ".wav")
        if not os.path.exists(path):
            parts = [np.array(g.audio).reshape(-1) for g in model.generate(text=text, voice=voice, speed=speed, lang_code=lang)]
            sf.write(path, np.concatenate(parts) if parts else np.zeros(1), rate)
        a, _ = sf.read(path, dtype="float32")
        return a

    for st in job["steps"]:
        audio, cues, caps, t = [], [], [], 0.0
        for line in st["lines"]:
            if "cue" in line:
                if t > 0:
                    audio.append(np.zeros(int(cue_gap * rate), dtype="float32")); t += cue_gap
                cues.append({"t": round(t, 2), "focus": line["cue"]})
                continue
            a = synth(line["speak"])
            caps.append({"t": round(t, 2), "end": round(t + len(a) / rate, 2), "text": line["caption"]})
            audio.append(a); t += len(a) / rate
            audio.append(np.zeros(int(gap * rate), dtype="float32")); t += gap
        d = os.path.join(out, st["tour"])
        os.makedirs(d, exist_ok=True)
        wav = os.path.join(cache, f"_{st['tour']}_{st['step']}.wav")
        sf.write(wav, np.concatenate(audio), rate)
        mp3 = os.path.join(d, f"{st['step']}.mp3")
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", wav, *r["encoder"], mp3], check=True)
        os.remove(wav)
        manifest[st["step"]] = {"file": f"voice/{st['tour']}/{st['step']}.mp3", "duration": round(t, 2), "cues": cues, "captions": caps}
        print(f"  {st['tour']}/{st['step']}: {t:.1f} s", file=sys.stderr)
    with open(job["manifest"], "w") as f:
        json.dump(manifest, f)

if __name__ == "__main__":
    main()
