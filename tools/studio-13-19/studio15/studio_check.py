"""Read-only media check, optionally publish a verified preview. Python 3.9+."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

MIB = 1024 ** 2
INPUT = ["-protocol_whitelist", "file", "-format_whitelist",
         "mov,matroska,webm,mpegts,flv,avi"]
BASE = ["ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-n", "-xerror",
        "-abort_on", "empty_output_stream"]


class Stop(Exception):
    pass


def run(cmd, failure):
    try:
        p = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True,
                           encoding="utf-8", errors="replace", timeout=7200)
    except FileNotFoundError:
        raise Stop("tool_missing_" + cmd[0])
    except subprocess.TimeoutExpired:
        raise Stop("timeout")
    if p.returncode:
        raise Stop(failure)
    return p.stdout, p.stderr


def measure(path, stats, track):
    meta, _ = run(["ffprobe", "-v", "error", *INPUT, "-show_entries",
                   "stream=index,codec_type,width,height:stream_disposition=attached_pic",
                   "-of", "json", "-i", str(path)], "unreadable")
    streams = json.loads(meta).get("streams", [])
    video = next((s for s in streams if s["codec_type"] == "video"
                  and not s.get("disposition", {}).get("attached_pic")), None)
    if not video:
        raise Stop("no_video")
    stats.update(width=video.get("width"), height=video.get("height"))
    audio = [s for s in streams if s["codec_type"] == "audio"]
    stats.update(audio_tracks=len(audio), selected_audio=track)
    if track >= len(audio):
        raise Stop("no_audio" if not audio else "no_such_track")
    mapping = ["-map", "0:" + str(video["index"]), "-map", "0:" + str(audio[track]["index"])]
    progress, log = run([*BASE, "-progress", "pipe:1", "-stats_period", "3600", *INPUT,
                         "-i", str(path), *mapping, "-af", "volumedetect", "-f", "null", "-"],
                        "decode_failed")
    frames = re.findall(r"^frame=\s*(\d+)", progress, re.M)
    stats["frames"] = int(frames[-1]) if frames else 0
    if stats["frames"] < 2:
        raise Stop("no_video_frames")
    peaks = re.findall(r"^\[Parsed_volumedetect_[^\]]+\] max_volume: (-?[\d.]+) dB", log, re.M)
    if not peaks:
        raise Stop("no_audio_measurement")
    stats["peak_dbfs"] = max(map(float, peaks))
    if stats["peak_dbfs"] <= -60:
        raise Stop("silent_or_too_quiet")
    return mapping


def check(args, report):
    source = args.source.absolute()
    out = args.clip.absolute() if args.clip else None
    if not source.is_file():
        raise Stop("missing_source")
    if out and (out.suffix.lower() != ".mp4" or not out.parent.is_dir()):
        raise Stop("invalid_destination")
    if out and os.path.lexists(out):
        raise Stop("destination_exists")
    folder = out.parent if out else source.parent
    original = source.stat()
    report["source_bytes"] = original.st_size
    reserve = args.reserve_mib * MIB
    required = reserve + ((args.seconds * 2 + 8) * MIB if out else 0)

    def capacity(minimum):
        disk = shutil.disk_usage(folder)
        report["disk"] = dict(used_bytes=disk.used, free_bytes=disk.free,
                              required_bytes=minimum)
        if disk.free < minimum:
            raise Stop("low_space")

    def guards():
        state = source.stat()
        if (state.st_size, state.st_mtime_ns) != (original.st_size, original.st_mtime_ns):
            raise Stop("source_changed")

    capacity(required)
    report["stage"] = "source"
    mapping = measure(source, report.setdefault("source", {}), args.track)
    guards()
    if not out:
        return
    report["stage"] = "export"
    capacity(required)
    with tempfile.TemporaryDirectory(dir=folder, prefix=".zoe-preview-") as tmp:
        preview = Path(tmp) / "preview.mp4"
        run([*BASE, *INPUT, "-i", str(source), *mapping, "-t", str(args.seconds),
             "-map_metadata", "-1", "-map_chapters", "-1",
             "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-pix_fmt", "yuv420p",
             "-c:v", "libx264", "-preset", "veryfast", "-maxrate", "6M", "-bufsize", "12M",
             "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(preview)],
            "export_failed")
        report["stage"] = "verify_clip"
        measure(preview, report.setdefault("clip", {}), 0)
        guards()
        capacity(reserve)
        report["stage"] = "publish"
        # Publish in one step, also if another writer races the initial check.
        os.link(preview, out)
        report["published"] = True


def nonnegative(value):
    n = int(value)
    if n < 0:
        raise argparse.ArgumentTypeError("Wert muss mindestens 0 sein.")
    return n


def main():
    parser = argparse.ArgumentParser(description="ZOE Studio – lokale Aufnahme prüfen")
    parser.add_argument("source", type=Path)
    parser.add_argument("--clip", type=Path, help="optionale neue MP4-Datei")
    parser.add_argument("--seconds", type=int, choices=range(1, 31), default=10)
    parser.add_argument("--reserve-mib", type=nonnegative, default=2048)
    parser.add_argument("--track", type=nonnegative, default=0)
    args = parser.parse_args()
    report = dict(ok=False, stage="preflight", published=False)
    try:
        check(args, report)
        report.update(ok=True, stage="done")
    except Stop as exc:
        report["error"] = str(exc)
    except FileExistsError:
        report["error"] = "destination_exists"
    except OSError as exc:
        report.update(error="filesystem_error", errno=exc.errno)
    except (ValueError, KeyError):
        report["error"] = "invalid_measurement"
    print(json.dumps(report, allow_nan=False))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
