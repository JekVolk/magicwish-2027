#!/usr/bin/env python3
"""MagicWish 2027 — Local Audio Mastering & Web Export Pipeline (ffmpeg).

Normalizes loudness (EBU R128 loudnorm), trims leading/trailing silence gently,
applies clean fade-in/fade-out, exports optimized MP3 + OGG to:
    C:\\project\\new-year\\website\\assets\\audio\\{music,sfx}\\
and writes a complete JSON manifest:
    C:\\project\\new-year\\website\\assets\\audio\\manifest.json
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import soundfile as sf


def run_ffmpeg(args: list[str]) -> subprocess.CompletedProcess[str]:
    cmd = ["ffmpeg", "-y", "-hide_banner", *args]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg failed ({res.returncode}): {' '.join(cmd)}\n{res.stderr[-1200:]}")
    return res


def probe_duration(path: Path) -> float:
    try:
        info = sf.info(str(path))
        return float(info.duration)
    except Exception:
        res = subprocess.run(
            [
                "ffprobe", "-v", "error", "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1", str(path),
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        return float(res.stdout.strip())


def build_trim_filter(is_music: bool) -> str:
    # Conservative thresholds so natural reverb tails & soft breezes stay intact.
    thresh = "-58dB" if is_music else "-52dB"
    start_dur = "0.02"
    end_dur = "0.18" if is_music else "0.08"
    return (
        f"silenceremove=start_periods=1:start_duration={start_dur}:start_threshold={thresh},"
        f"areverse,silenceremove=start_periods=1:start_duration={end_dur}:start_threshold={thresh},areverse"
    )


def measure_loudnorm(src: Path, pre_filter: str, target_i: float, target_tp: float, target_lra: float) -> dict[str, str] | None:
    af = f"{pre_filter},loudnorm=I={target_i}:TP={target_tp}:LRA={target_lra}:print_format=json"
    cmd = ["ffmpeg", "-y", "-hide_banner", "-i", str(src), "-af", af, "-f", "null", "-"]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        return None
    match = re.search(r"\{\s*\"input_i\".*?\}", res.stderr, flags=re.DOTALL)
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
        if data.get("input_i") in ("-inf", "inf", None):
            return None
        return data
    except json.JSONDecodeError:
        return None


def process_one(
    src: Path,
    dst_dir: Path,
    is_music: bool,
    tmp_dir: Path,
) -> dict[str, Any]:
    stem = src.stem
    sidecar_meta: dict[str, Any] = {}
    meta_path = src.with_suffix(".json")
    if meta_path.exists():
        try:
            sidecar_meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except Exception:
            sidecar_meta = {}

    raw_dur = probe_duration(src)
    target_i = -16.0 if is_music else -17.0
    target_tp = -1.5
    target_lra = 11.0 if is_music else 12.0

    # Trim silence first to a clean intermediate WAV so fades align to real duration.
    trimmed_wav = tmp_dir / f"{stem}_trimmed.wav"
    trim_f = build_trim_filter(is_music)
    run_ffmpeg(["-i", str(src), "-af", trim_f, "-ar", "48000", "-ac", "2", str(trimmed_wav)])
    trim_dur = probe_duration(trimmed_wav)
    # Guard against over-trimming delicate sounds.
    if trim_dur < max(0.25, raw_dur * 0.35):
        trimmed_wav = src
        trim_dur = raw_dur

    fade_in_s = 0.25 if is_music else 0.012
    fade_out_s = min(1.2, trim_dur * 0.25) if is_music else min(0.08, trim_dur * 0.18)
    fade_out_start = max(0.0, trim_dur - fade_out_s)
    fade_f = f"afade=t=in:st=0:d={fade_in_s:.3f},afade=t=out:st={fade_out_start:.3f}:d={fade_out_s:.3f}"

    # Two-pass EBU R128 loudnorm for >= 3.0s audio; safe peak-balanced single-pass for short SFX.
    norm_f = ""
    norm_mode = "two-pass-loudnorm"
    if trim_dur >= 3.0:
        stats = measure_loudnorm(trimmed_wav, fade_f, target_i, target_tp, target_lra)
        if stats:
            norm_f = (
                f"loudnorm=I={target_i}:TP={target_tp}:LRA={target_lra}:"
                f"measured_I={stats['input_i']}:measured_TP={stats['input_tp']}:"
                f"measured_LRA={stats['input_lra']}:measured_thresh={stats['input_thresh']}:"
                f"offset={stats['target_offset']}:linear=true"
            )
        else:
            norm_mode = "single-pass-loudnorm"
            norm_f = f"loudnorm=I={target_i}:TP={target_tp}:LRA={target_lra}"
    else:
        norm_mode = "peak-safe-dynaudnorm-free"
        # Short transients (chime, pop, snow_hit) stay punchy & undistorted via ceiling limiter.
        norm_f = "alimiter=limit=0.84:level=false"

    master_wav = tmp_dir / f"{stem}_master.wav"
    run_ffmpeg(["-i", str(trimmed_wav), "-af", f"{fade_f},{norm_f}", "-ar", "48000", "-ac", "2", str(master_wav)])

    dst_dir.mkdir(parents=True, exist_ok=True)
    mp3_path = dst_dir / f"{stem}.mp3"
    ogg_path = dst_dir / f"{stem}.ogg"

    mp3_q = "3" if is_music else "4"  # ~160kbps VBR music, ~128kbps VBR SFX
    ogg_q = "4" if is_music else "3"  # ~128kbps music, ~110kbps SFX

    run_ffmpeg(["-i", str(master_wav), "-c:a", "libmp3lame", "-q:a", mp3_q, "-ar", "44100", "-map_metadata", "-1", str(mp3_path)])
    run_ffmpeg(["-i", str(master_wav), "-c:a", "libvorbis", "-q:a", ogg_q, "-ar", "44100", "-map_metadata", "-1", str(ogg_path)])

    final_dur = round(probe_duration(master_wav), 3)
    category = "music" if is_music else "sfx"

    return {
        "id": stem,
        "category": category,
        "duration": final_dur,
        "sample_rate": 44100,
        "channels": 2,
        "loudness_target_lufs": target_i if norm_mode.endswith("loudnorm") else None,
        "normalization_mode": norm_mode,
        "mp3": {
            "path": f"assets/audio/{category}/{mp3_path.name}",
            "size_bytes": mp3_path.stat().st_size,
        },
        "ogg": {
            "path": f"assets/audio/{category}/{ogg_path.name}",
            "size_bytes": ogg_path.stat().st_size,
        },
        "source_model": sidecar_meta.get("model", "unknown"),
        "is_placeholder_synth": bool(sidecar_meta.get("is_placeholder_synth", False)),
        "license": sidecar_meta.get("license"),
        "title": sidecar_meta.get("title"),
        "description": sidecar_meta.get("description"),
        "bpm": sidecar_meta.get("bpm"),
        "key": sidecar_meta.get("key"),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Normalize and export MagicWish 2027 audio via ffmpeg")
    parser.add_argument("--music-dir", default=r"C:\project\new-year\assets\audio_raw\music", help="Input raw music directory")
    parser.add_argument("--sfx-dir", default=r"C:\project\new-year\assets\audio_raw\sfx", help="Input raw SFX directory")
    parser.add_argument("--out-dir", default=r"C:\project\new-year\website\assets\audio", help="Output web audio directory")
    args = parser.parse_args()

    t0 = time.perf_counter()
    music_dir = Path(args.music_dir)
    sfx_dir = Path(args.sfx_dir)
    out_dir = Path(args.out_dir)
    tmp_dir = out_dir / "_tmp_master"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    audio_exts = {".wav", ".flac", ".mp3", ".ogg"}
    music_files = sorted(p for p in music_dir.glob("*") if p.is_file() and p.suffix.lower() in audio_exts) if music_dir.exists() else []
    sfx_files = sorted(p for p in sfx_dir.glob("*") if p.is_file() and p.suffix.lower() in audio_exts) if sfx_dir.exists() else []

    if not music_files and not sfx_files:
        print(f"No audio files found in {music_dir} or {sfx_dir}", file=sys.stderr)
        return 1

    music_entries = []
    for p in music_files:
        entry = process_one(p, out_dir / "music", is_music=True, tmp_dir=tmp_dir)
        music_entries.append(entry)
        print(
            f"[music] {entry['id']:24s} | {entry['duration']:5.2f}s | "
            f"MP3 {entry['mp3']['size_bytes']/1024:6.1f} KB | OGG {entry['ogg']['size_bytes']/1024:6.1f} KB | {entry['normalization_mode']}"
        )

    sfx_entries = []
    for p in sfx_files:
        entry = process_one(p, out_dir / "sfx", is_music=False, tmp_dir=tmp_dir)
        sfx_entries.append(entry)
        print(
            f"[sfx]   {entry['id']:24s} | {entry['duration']:5.2f}s | "
            f"MP3 {entry['mp3']['size_bytes']/1024:6.1f} KB | OGG {entry['ogg']['size_bytes']/1024:6.1f} KB | {entry['normalization_mode']}"
        )

    # Clean up temporary intermediate WAVs
    for f in tmp_dir.glob("*"):
        f.unlink(missing_ok=True)
    tmp_dir.rmdir()

    total_mp3 = sum(x["mp3"]["size_bytes"] for x in music_entries + sfx_entries)
    total_ogg = sum(x["ogg"]["size_bytes"] for x in music_entries + sfx_entries)
    manifest = {
        "project": "MagicWish 2027",
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "totals": {
            "music_tracks": len(music_entries),
            "music_duration_sec": round(sum(x["duration"] for x in music_entries), 2),
            "sfx_tracks": len(sfx_entries),
            "mp3_total_bytes": total_mp3,
            "ogg_total_bytes": total_ogg,
        },
        "music": music_entries,
        "sfx": sfx_entries,
    }
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(
        f"Done in {manifest['elapsed_sec']:.2f}s! "
        f"MP3 total: {total_mp3/(1024*1024):.2f} MB, OGG total: {total_ogg/(1024*1024):.2f} MB. "
        f"Manifest: {manifest_path}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
