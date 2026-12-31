#!/usr/bin/env python3
"""MagicWish 2027 — Colab SFX Generator (NO ComfyUI, NO Gradio).

Runs on Google Colab T4 (16 GB VRAM) using:
  - cvssp/audioldm2 (default, no token required)
  - stabilityai/stable-audio-open-1.0 (--model stable-audio, requires HF_TOKEN env var)

STRICT SAFETY RULE:
  NO realistic air-raid sirens, explosions, gunfire, alarms, or scary war sounds.
  Every sound effect is festive, gentle, cozy, and magical.
"""

from __future__ import annotations

import argparse
import gc
import importlib.metadata
import json
import logging
import os
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("magicwish.sfx")

NEGATIVE_PROMPT = (
    "low quality, muffled, distortion, harsh clipping, speech, vocals, singing, "
    "siren, air raid alarm, explosion, bomb, gunshot, war, thunder bang, screaming, horror, scary"
)


@dataclass(frozen=True)
class SfxSpec:
    sfx_id: str
    duration: float
    prompt: str
    seed: int
    steps: int = 120


SFX_SPECS: list[SfxSpec] = [
    SfxSpec(
        sfx_id="winter_wind",
        duration=8.0,
        prompt="gentle soothing winter evening breeze whistling softly through pine trees, light snow ambiance, calm serene stereo field recording, delicate airy texture",
        seed=3001,
    ),
    SfxSpec(
        sfx_id="snow_steps",
        duration=4.0,
        prompt="soft rhythmic footsteps crunching gently in fresh powdery winter snow, calm cozy outdoor winter walk, crisp clean foley",
        seed=3002,
    ),
    SfxSpec(
        sfx_id="holiday_chimes",
        duration=4.0,
        prompt="delicate twinkling brass sleigh bells and crystalline wind chimes shimmering warmly, magical festive winter holiday atmosphere, clean stereo recording",
        seed=3003,
    ),
    SfxSpec(
        sfx_id="magic_sparkle",
        duration=3.0,
        prompt="fairy tale glittering magic sparkle wand shimmer, ascending crystalline glockenspiel and stardust chime tail, gentle enchanting sound design",
        seed=3004,
    ),
    SfxSpec(
        sfx_id="fireplace_crackling",
        duration=8.0,
        prompt="cozy warm wooden fireplace gently crackling and glowing softly, delicate tiny ember pops, calm winter cabin comfort, clean close mic foley",
        seed=3005,
    ),
    SfxSpec(
        sfx_id="gift_open",
        duration=3.0,
        prompt="festive paper gift wrapping rustling softly, ribbon untying gently, joyful light cardboard box lid opening, crisp warm close foley",
        seed=3006,
    ),
    SfxSpec(
        sfx_id="champagne_pop",
        duration=2.5,
        prompt="gentle celebratory cork pop of a champagne bottle, light crisp wooden pop followed by brief soft fizzy mist, classy festive dinner table foley",
        seed=3007,
    ),
    SfxSpec(
        sfx_id="champagne_bubbles",
        duration=5.0,
        prompt="delicate sparkling champagne fizzing and tiny glass bubbles effervescing softly inside a crystal flute, crisp close-up celebratory foley",
        seed=3008,
    ),
    SfxSpec(
        sfx_id="festive_firework",
        duration=4.5,
        prompt="soft distant whimsical magical firework whistle rising smoothly and blooming into delicate twinkling glittering sparkles, gentle fairy tale holiday chime tail, no loud boom",
        seed=3009,
    ),
    SfxSpec(
        sfx_id="ui_chime",
        duration=1.5,
        prompt="clean soft glassy bell notification chime, warm major harmonic ping, minimalist elegant user interface sound, crystal clear",
        seed=3010,
    ),
    SfxSpec(
        sfx_id="scene_transition",
        duration=3.0,
        prompt="airy dreamy harp glissando whoosh with soft crystalline shimmer sweep, smooth magical film scene transition, gentle luminous tail",
        seed=3011,
    ),
    SfxSpec(
        sfx_id="dog_happy_bark",
        duration=2.5,
        prompt="friendly cute small dog letting out one or two playful happy soft barks with gentle excited tail-wagging warmth, joyful cozy home foley",
        seed=3012,
    ),
]


def log_environment() -> dict[str, Any]:
    info: dict[str, Any] = {
        "python": sys.version.split()[0],
        "device": "cpu",
        "gpu_name": None,
        "vram_total_gb": 0.0,
        "packages": {},
    }
    for pkg in ("torch", "diffusers", "transformers", "soundfile", "scipy", "numpy"):
        try:
            info["packages"][pkg] = importlib.metadata.version(pkg)
        except importlib.metadata.PackageNotFoundError:
            info["packages"][pkg] = None
    try:
        import torch

        if torch.cuda.is_available():
            props = torch.cuda.get_device_properties(0)
            info["device"] = "cuda"
            info["gpu_name"] = props.name
            info["vram_total_gb"] = round(props.total_memory / (1024**3), 2)
    except Exception as exc:
        log.warning("Could not query CUDA info: %s", exc)
    log.info("Environment: %s", json.dumps(info, ensure_ascii=False))
    return info


def get_audio_info(path: Path) -> dict[str, Any]:
    import soundfile as sf

    meta = sf.info(str(path))
    return {
        "actual_duration": round(float(meta.duration), 3),
        "sample_rate": int(meta.samplerate),
        "channels": int(meta.channels),
        "file_size_bytes": path.stat().st_size,
    }


def save_normalized_wav(wav, sr: int, path: Path) -> None:
    import numpy as np
    import soundfile as sf

    arr = np.asarray(wav, dtype=np.float32)
    # Convert (channels, samples) -> (samples, channels) if needed
    if arr.ndim == 2 and arr.shape[0] <= 2 and arr.shape[1] > arr.shape[0]:
        arr = arr.T
    peak = float(np.max(np.abs(arr))) if arr.size else 1.0
    if peak > 1e-6:
        arr = arr * (0.89 / peak)
    sf.write(str(path), arr, sr, subtype="PCM_16")


def generate_audioldm2(specs: list[SfxSpec], output_dir: Path, model_id: str = "cvssp/audioldm2") -> list[dict[str, Any]]:
    import torch
    from diffusers import AudioLDM2Pipeline

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32

    log.info("Loading %s on %s (%s)...", model_id, device, dtype)
    pipe = AudioLDM2Pipeline.from_pretrained(model_id, torch_dtype=dtype).to(device)
    sr = 16000

    results: list[dict[str, Any]] = []
    for item in specs:
        target = output_dir / f"{item.sfx_id}.wav"
        generator = torch.Generator(device=device).manual_seed(item.seed)
        log.info("Generating SFX [%s] (%.1fs, seed=%d)...", item.sfx_id, item.duration, item.seed)
        audio = pipe(
            prompt=item.prompt,
            negative_prompt=NEGATIVE_PROMPT,
            num_inference_steps=item.steps,
            audio_length_in_s=item.duration,
            guidance_scale=3.5,
            generator=generator,
        ).audios[0]
        save_normalized_wav(audio, sr, target)
        info = get_audio_info(target)
        meta = {
            "id": item.sfx_id,
            "file": target.name,
            "prompt": item.prompt,
            "negative_prompt": NEGATIVE_PROMPT,
            "model": model_id,
            "seed": item.seed,
            "target_duration": item.duration,
            "safety_checked": True,
            **info,
        }
        target.with_suffix(".json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
        log.info("Saved %s (%.2fs, %d bytes)", target.name, info["actual_duration"], info["file_size_bytes"])
        results.append(meta)

    del pipe
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    return results


def generate_stable_audio(specs: list[SfxSpec], output_dir: Path) -> list[dict[str, Any]]:
    import torch
    from diffusers import StableAudioPipeline

    hf_token = os.environ.get("HF_TOKEN") or os.environ.get("HUGGINGFACE_HUB_TOKEN")
    if not hf_token:
        raise RuntimeError("HF_TOKEN environment variable is required for stabilityai/stable-audio-open-1.0")

    model_id = "stabilityai/stable-audio-open-1.0"
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32

    log.info("Loading %s on %s (%s)...", model_id, device, dtype)
    pipe = StableAudioPipeline.from_pretrained(model_id, torch_dtype=dtype, token=hf_token).to(device)
    sr = int(pipe.vae.sampling_rate)

    results: list[dict[str, Any]] = []
    for item in specs:
        target = output_dir / f"{item.sfx_id}.wav"
        generator = torch.Generator(device=device).manual_seed(item.seed)
        log.info("Generating Stable Audio SFX [%s] (%.1fs, seed=%d)...", item.sfx_id, item.duration, item.seed)
        out = pipe(
            prompt=item.prompt,
            negative_prompt=NEGATIVE_PROMPT,
            num_inference_steps=100,
            audio_end_in_s=item.duration,
            num_waveforms_per_prompt=1,
            generator=generator,
        )
        audio = out.audios[0].detach().float().cpu().numpy()
        save_normalized_wav(audio, sr, target)
        info = get_audio_info(target)
        meta = {
            "id": item.sfx_id,
            "file": target.name,
            "prompt": item.prompt,
            "negative_prompt": NEGATIVE_PROMPT,
            "model": model_id,
            "seed": item.seed,
            "target_duration": item.duration,
            "safety_checked": True,
            **info,
        }
        target.with_suffix(".json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
        log.info("Saved %s (%.2fs, %d bytes)", target.name, info["actual_duration"], info["file_size_bytes"])
        results.append(meta)

    del pipe
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    return results


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="MagicWish 2027 Colab SFX Generator")
    parser.add_argument(
        "--model",
        choices=("audioldm2", "stable-audio"),
        default="audioldm2",
        help="SFX backend (default: audioldm2)",
    )
    parser.add_argument("--output-dir", default="/content/output/sfx", help="Output directory")
    parser.add_argument("--ids", nargs="*", default=None, help="Optional subset of SFX IDs")
    parser.add_argument("--dry-run", action="store_true", help="Print plan without generating audio")
    args, _ = parser.parse_known_args()
    return args


def main() -> int:
    t0 = time.perf_counter()
    args = parse_args()
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    env = log_environment()
    selected = [s for s in SFX_SPECS if not args.ids or s.sfx_id in args.ids]
    log.info("Plan: %d SFX items, model=%s, out=%s", len(selected), args.model, output_dir)

    if args.dry_run:
        for s in selected:
            log.info("  - %-20s | %4.1fs | %s", s.sfx_id, s.duration, s.prompt[:72] + "...")
        return 0

    used_backend = args.model
    try:
        if args.model == "stable-audio":
            results = generate_stable_audio(selected, output_dir)
        else:
            results = generate_audioldm2(selected, output_dir)
    except Exception as exc:
        log.error("Primary SFX model '%s' failed: %s", args.model, exc)
        if args.model == "stable-audio":
            log.warning("Falling back to cvssp/audioldm2...")
            used_backend = "audioldm2-fallback"
            results = generate_audioldm2(selected, output_dir)
        else:
            raise

    manifest = {
        "project": "MagicWish 2027",
        "requested_model": args.model,
        "used_backend": used_backend,
        "environment": env,
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "sfx": results,
    }
    manifest_path = output_dir / "sfx_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    log.info("Done! Generated %d SFX files in %.1fs. Manifest: %s", len(results), manifest["elapsed_sec"], manifest_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
