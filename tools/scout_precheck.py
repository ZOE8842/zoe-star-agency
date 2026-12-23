"""Read one authorized 15s sample from stdin. No network, media files or transcript."""
import argparse
import io
import json
import sys

import av
import numpy as np

RATE = 16000
MAX_BYTES = 16 * 1024 * 1024


def visual(frames):
    if len(frames) < 60 or min(frames) != 0 or max(frames) < 59:
        return "unknown"
    a = np.stack([frames[i] for i in range(60)]).astype(np.int16)
    if np.max(a) < 12:
        return "black_review"
    # Changes in a small part of the picture matter. Never equate stillness with absence.
    def same(x, y):
        return np.mean(np.abs(x-y) > 10, axis=(1, 2)) < .002
    if same(a, a[0]).all():
        return "still_review"
    for lag in range(4, 21):
        if same(a[lag:], a[:-lag]).all():
            return "loop_review"
    return "changing"


def speech(audio, model):
    if model is None or audio.size < 15 * RATE:
        return "unknown"
    from faster_whisper.vad import get_speech_timestamps
    votes = []
    for part in np.split(audio[:15 * RATE], 3):
        # Codex-P2 (V2): ohne Polster zaehlen, sonst erfuellen ~1,2 s Sprache durch 2 x 400 ms Puffer die 2 s
        spans = get_speech_timestamps(part, speech_pad_ms=0)
        if sum(s["end"]-s["start"] for s in spans) < 2 * RATE:
            return "unknown"
        lang, prob, _ = model.detect_language(audio=part)
        if not prob >= .90:
            return "unknown"
        votes.append(lang)
    if len(set(votes)) != 1:
        return "mixed"
    return votes[0] if votes[0] in ("de", "fr", "ar") else "other"


def decode(blob, fmt):
    if not blob or len(blob) > MAX_BYTES or fmt not in ("mp4", "flv", "mpegts"):
        raise ValueError("sample")
    frames, chunks = {}, []
    resampler = av.AudioResampler(format="fltp", layout="mono", rate=RATE)
    size = 0
    start = {}
    with av.open(io.BytesIO(blob), format=fmt, options={"protocol_whitelist": "pipe"}) as src:
        selected = list(src.streams.video[:1]) + list(src.streams.audio[:1])
        if not selected or len(src.streams) > 8:
            raise ValueError("streams")
        for idx, f in enumerate(src.decode(*selected)):
            if idx >= 4000 or f.time is None:
                raise ValueError("timing")
            video = isinstance(f, av.VideoFrame)
            t = f.time - start.setdefault(video, f.time)
            if t < 0:
                raise ValueError("timing")
            if t >= 16:
                break
            if video:
                if f.width*f.height > 3840*2160:
                    raise ValueError("resolution")
                slot = int(t*4)
                if slot < 60 and slot not in frames:
                    frames[slot] = f.reformat(width=128, height=72, format="gray").to_ndarray()
            else:
                if abs(t-size/RATE) > .15:
                    raise ValueError("audio gap")
                for a in resampler.resample(f):
                    chunks.append(a.to_ndarray().reshape(-1))
                    size += a.samples
    for a in resampler.resample(None) if chunks else []:
        chunks.append(a.to_ndarray().reshape(-1))
    return frames, np.concatenate(chunks) if chunks else np.empty(0, dtype=np.float32)


def assess(image, lang, gaming=False):
    # A sample never establishes an exclusive language or a permanently static LIVE.
    labels = ["zoe_game_confirmed"] if gaming is True else []
    if lang in ("de", "fr"):
        # 00 (Oberchat 07:01): eine 15-s-Probe ist nur ein Hinweis und darf die V1-Reihenfolge nicht
        # beeinflussen. Daher eigener Hinweisname (Muster zoe_ar_sample), NIE zoe_speech_de/fr.
        labels.append("zoe_" + lang + "_sample")
    if image in ("still_review", "black_review", "loop_review"):
        labels.append("zoe_" + image)
    if lang == "ar":
        labels.append("zoe_ar_sample")
    return dict(visual=image, speech_sample=lang, labels=labels,
                review=image != "changing" or lang not in ("de", "fr"))


# Labels, die andere Teile der App tragen (Quelle/Herkunft) und immer erhalten bleiben muessen
KEEP = ("neu", "backstage", "fr_suche")
MAX_LABELS = 10
# Hinweise, die NUR dieser Vorcheck erzeugt (assess); nur diese werden bei neuer Probe ersetzt
OWN = ("zoe_de_sample", "zoe_fr_sample", "zoe_ar_sample", "zoe_still_review", "zoe_black_review", "zoe_loop_review",
       "zoe_game_confirmed")
# zoe_game_confirmed wird NICHT ersetzt (kann aus anderer Quelle stammen), alte Probe-Namen fallen weg
REPLACED = tuple(l for l in OWN if l != "zoe_game_confirmed") + ("zoe_speech_de", "zoe_speech_fr")


def merge_labels(existing, new):
    """00 (Oberchat 07:01): Labels fuer dieselbe aktuelle scout_feed-Zeile zusammenfuehren.
    neu/backstage/fr_suche bleiben IMMER erhalten. Ersetzt werden NUR die Hinweise, die dieser Vorcheck
    selbst erzeugt (OWN, dazu die alten Probe-Namen zoe_speech_de/fr). V1-Signale anderer Quellen
    (z.B. zoe_speech_ar_only, zoe_static_confirmed) bleiben und gehen beim Kuerzen vor den Hinweisen
    (Pruefer-P2: sonst wuerde eine Probe die V1-Reihenfolge indirekt aendern). Hart hoechstens 10."""
    # Pruefer-P3: ein String ist keine Labelliste (sonst Zerlegung in Einzelbuchstaben)
    existing = [l for l in existing if isinstance(l, str)] if isinstance(existing, (list, tuple)) else []
    new = [l for l in new if isinstance(l, str)] if isinstance(new, (list, tuple)) else []
    keep = [l for l in KEEP if l in existing]
    signals = [l for l in existing if l.startswith("zoe_") and l not in REPLACED]
    # Codex 0744: scoutReasons wertet zoe_speech_de/fr als Gegensignal zu zoe_speech_ar_only. Werden die alten
    # Namen entfernt, darf "Nur Arabisch" nicht neu entstehen: bei Widerspruch (Herkunft unklar) beide neutralisieren.
    if "zoe_speech_ar_only" in existing and ("zoe_speech_de" in existing or "zoe_speech_fr" in existing):
        signals = [l for l in signals if l != "zoe_speech_ar_only"]
    fresh = [l for l in new if l in OWN]
    other = [l for l in existing if l not in KEEP and not l.startswith("zoe_")]
    out = []
    for l in keep + signals + fresh + other:
        if l not in out:
            out.append(l)
    return out[:MAX_LABELS]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--format", choices=["mp4", "flv", "mpegts"], required=True)
    parser.add_argument("--model")
    parser.add_argument("--verified-gaming-category", action="store_true")
    args = parser.parse_args()
    av.logging.set_level(av.logging.PANIC)
    try:
        frames, audio = decode(sys.stdin.buffer.read(MAX_BYTES+1), args.format)
        model = None
        if args.model and audio.size >= 15 * RATE:
            from faster_whisper import WhisperModel
            model = WhisperModel(args.model, device="cpu", compute_type="int8",
                                 cpu_threads=4, local_files_only=True)
        print(json.dumps(assess(visual(frames), speech(audio, model), args.verified_gaming_category)))
    except Exception:
        print(json.dumps(assess("unknown", "unknown")))
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
