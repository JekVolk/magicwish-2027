#!/usr/bin/env python3
"""MagicWish 2027 — Colab Music Generator (NO ComfyUI, NO Gradio).

Designed to run on a Google Colab T4 (16 GB VRAM) via:
    colab exec -f colab/generate_music.py
    python generate_music.py --model ace-step
    python generate_music.py --model ace-flash --variants 2 --format wav

Models:
  - ace-step (default): ACE-Music/ACE-Step-1.5 (MIT License, safe for any project)
  - ace-flash:          ACE-Music/ACE-Music-V1-Flash (Apache-2.0 code / Community License weights)
  - fallback:           facebook/musicgen-small via transformers (Apache-2.0 / CC-BY-NC 4.0 weights)

Generates 7 strictly instrumental soundtracks (~160s total, 2 variants each by default)
with a shared melodic mood progressing from hopeful B-minor into radiant D-major.
"""

from __future__ import annotations

import argparse
import gc
import importlib.metadata
import json
import logging
import os
import shutil
import subprocess
import sys
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("magicwish.music")


@dataclass(frozen=True)
class SceneTrack:
    scene_id: str
    title: str
    duration: int  # seconds
    bpm: int
    key: str
    prompt: str
    base_seed: int


SCENES: list[SceneTrack] = [
    SceneTrack(
        scene_id="scene_01_prologue",
        title="Winter Twilight Prologue",
        duration=22,
        bpm=72,
        key="Bm",
        prompt=(
            "Strictly instrumental cinematic winter ambient prologue, NO vocals, no singing, "
            "no speech, hopeful B minor, crystalline celesta motif, soft warm cello sustain, "
            "distant gentle sleigh bells, delicate snowfall atmosphere, pristine studio mix, "
            "magical nostalgic New Year mood"
        ),
        base_seed=202701,
    ),
    SceneTrack(
        scene_id="scene_02_snow_memories",
        title="Snowfall & Quiet Wishes",
        duration=22,
        bpm=78,
        key="Bm -> G",
        prompt=(
            "Strictly instrumental gentle neo-classical winter soundtrack, NO vocals, no lyrics, "
            "no choir words, B minor opening gracefully toward warm G major, felt piano arpeggios, "
            "lush soft string pad, subtle music box sparkle harmonics, peaceful starry night, "
            "emotional intimate film score"
        ),
        base_seed=202702,
    ),
    SceneTrack(
        scene_id="scene_03_lantern_path",
        title="Path of Warm Lanterns",
        duration=22,
        bpm=84,
        key="G -> Bm",
        prompt=(
            "Strictly instrumental hopeful magical orchestral vignette, NO vocals, no singing, "
            "G major warming into hopeful B minor cadence, soft pizzicato strings, warm acoustic "
            "guitar harmonics, soaring legato violin counter-melody, delicate triangle accents, "
            "glowing lanterns in snowy evening, clear mix"
        ),
        base_seed=202703,
    ),
    SceneTrack(
        scene_id="scene_04_hearth_magic",
        title="Cozy Hearth & Gift Magic",
        duration=22,
        bpm=88,
        key="D",
        prompt=(
            "Strictly instrumental warm cozy holiday film music, NO vocals, no speech, "
            "D major warmth, soft Rhodes electric piano chords, tender wooden flute melody, "
            "delicate celesta echoes of the prologue motif, warm cello bass, gentle sparkling "
            "hearth atmosphere, clean studio recording"
        ),
        base_seed=202704,
    ),
    SceneTrack(
        scene_id="scene_05_midnight_jazz",
        title="Festive Table & Midnight Jazz",
        duration=24,
        bpm=96,
        key="Em9 -> Dmaj9",
        prompt=(
            "Strictly instrumental cozy holiday lounge jazz, NO vocals, no scatting, "
            "sophisticated gentle jazz chord progression Em9 A13 Dmaj9 Gmaj9, warm Rhodes piano, "
            "soft vibraphone melody, mellow upright bass walking gently, subtle brushed snare "
            "and soft shaker, sparkling New Year dinner elegance"
        ),
        base_seed=202705,
    ),
    SceneTrack(
        scene_id="scene_06_wishes_harp",
        title="Starlit Wishes & Golden Harp",
        duration=22,
        bpm=82,
        key="F#m -> A -> D",
        prompt=(
            "Strictly instrumental ethereal magical harp piece, NO vocals, no lyrics, "
            "progression from F# minor through A major resolving upward toward D major, "
            "flowing shimmering concert harp arpeggios, airy warm string ensemble pad, "
            "glimmering wind chimes and celesta stars, wonder and anticipation before midnight"
        ),
        base_seed=202706,
    ),
    SceneTrack(
        scene_id="scene_07_new_year_2027",
        title="Radiant New Year 2027 Finale",
        duration=26,
        bpm=102,
        key="D",
        prompt=(
            "Strictly instrumental uplifting triumphant New Year finale, NO vocals, no lyrics, "
            "radiant D major orchestral ambient climax echoing the opening celesta motif transformed "
            "into joyous major, rich warm strings, soaring golden French horn pad, sparkling tubular "
            "bells and harp glissando, heartwarming celebratory ending resolving cleanly"
        ),
        base_seed=202707,
    ),
]

MODEL_SPECS: dict[str, dict[str, str]] = {
    "ace-step": {
        "name": "ACE-Music/ACE-Step-1.5",
        "repo_url": "https://github.com/ACE-Music/ACE-Step-1.5.git",
        "clone_dir": "/content/ACE-Step-1.5",
        "license": "MIT (code & weights — commercial-friendly)",
    },
    "ace-flash": {
        "name": "ACE-Music/ACE-Music-V1-Flash",
        "repo_url": "https://github.com/ACE-Music/ACE-Music-V1-Flash.git",
        "clone_dir": "/content/ACE-Music-V1-Flash",
        "license": "Apache-2.0 code / ACE Music v1 Flash Community License (personal/non-commercial default)",
    },
    "musicgen-small": {
        "name": "facebook/musicgen-small",
        "repo_url": "https://huggingface.co/facebook/musicgen-small",
        "clone_dir": "",
        "license": "Apache-2.0 code / CC-BY-NC 4.0 weights (fallback)",
    },
}


def log_environment() -> dict[str, Any]:
    """Log Python, PyTorch, CUDA device, VRAM, and key library versions."""
    info: dict[str, Any] = {
        "python": sys.version.split()[0],
        "device": "cpu",
        "gpu_name": None,
        "vram_total_gb": 0.0,
        "vram_free_gb": 0.0,
        "packages": {},
    }
    for pkg in ("torch", "torchaudio", "transformers", "diffusers", "soundfile", "scipy", "numpy", "acestep"):
        try:
            info["packages"][pkg] = importlib.metadata.version(pkg)
        except importlib.metadata.PackageNotFoundError:
            info["packages"][pkg] = None

    try:
        import torch

        if torch.cuda.is_available():
            props = torch.cuda.get_device_properties(0)
            free_b, total_b = torch.cuda.mem_get_info(0)
            info["device"] = "cuda"
            info["gpu_name"] = props.name
            info["vram_total_gb"] = round(total_b / (1024**3), 2)
            info["vram_free_gb"] = round(free_b / (1024**3), 2)
    except Exception as exc:  # pragma: no cover - defensive logging on Colab
        log.warning("Could not query CUDA info: %s", exc)

    log.info("Environment: %s", json.dumps(info, ensure_ascii=False))
    return info


def run_cmd(cmd: list[str], cwd: str | None = None, check: bool = True) -> subprocess.CompletedProcess[str]:
    log.info("$ %s", " ".join(cmd))
    return subprocess.run(cmd, cwd=cwd, check=check, text=True)


def get_audio_info(path: Path) -> dict[str, Any]:
    """Return real duration, sample rate, channels, and byte size for a saved audio file."""
    info: dict[str, Any] = {"file_size_bytes": path.stat().st_size if path.exists() else 0}
    try:
        import soundfile as sf

        meta = sf.info(str(path))
        info.update(
            {
                "actual_duration": round(float(meta.duration), 3),
                "sample_rate": int(meta.samplerate),
                "channels": int(meta.channels),
                "subtype": meta.subtype,
            }
        )
    except Exception as exc:
        log.warning("soundfile.info failed on %s: %s", path, exc)
    return info


def ensure_ace_step_installed(spec: dict[str, str]) -> Path:
    clone_dir = Path(spec["clone_dir"])
    if not clone_dir.exists():
        run_cmd(["git", "clone", "--depth", "1", spec["repo_url"], str(clone_dir)])
    try:
        import acestep  # noqa: F401
    except ImportError:
        run_cmd([sys.executable, "-m", "pip", "install", "-q", "soundfile", "scipy", "einops", "loguru"])
        run_cmd([sys.executable, "-m", "pip", "install", "-q", "-e", str(clone_dir), "--no-deps"], check=False)
        if str(clone_dir) not in sys.path:
            sys.path.insert(0, str(clone_dir))
    return clone_dir


def generate_with_ace_step(
    scenes: list[SceneTrack],
    output_dir: Path,
    variants: int,
    audio_format: str,
    model_key: str,
) -> list[dict[str, Any]]:
    """Invoke ACE-Step-1.5 native Python inference API (no Gradio)."""
    import torch

    spec = MODEL_SPECS[model_key]
    clone_dir = ensure_ace_step_installed(spec)

    if str(clone_dir) not in sys.path:
        sys.path.insert(0, str(clone_dir))

    from acestep.handler import AceStepHandler
    from acestep.inference import GenerationConfig, GenerationParams, generate_music
    from acestep.llm_inference import LLMHandler

    device = "cuda" if torch.cuda.is_available() else "cpu"
    log.info("Initializing %s on %s ...", spec["name"], device)

    dit_handler = AceStepHandler()
    dit_handler.initialize_service(
        project_root=str(clone_dir),
        config_path="acestep-v15-turbo",
        device=device,
    )

    llm_handler = None
    try:
        lm_handler = LLMHandler()
        ckpt_dir = str(clone_dir / "checkpoints")
        # Prefer PyTorch backend on Colab T4 to avoid vllm build/OOM issues.
        lm_handler.initialize(
            checkpoint_dir=ckpt_dir,
            lm_model_path="acestep-5Hz-lm-0.6B",
            backend="pt",
            device=device,
        )
        llm_handler = lm_handler
    except Exception as exc:
        log.warning("Optional 5Hz LM handler unavailable (%s); continuing with DiT only.", exc)

    results: list[dict[str, Any]] = []
    for scene in scenes:
        for v_idx in range(1, variants + 1):
            variant = f"v{v_idx}"
            seed = scene.base_seed + (v_idx - 1) * 100
            target_path = output_dir / f"{scene.scene_id}_{variant}.{audio_format}"
            tmp_dir = output_dir / "_tmp" / f"{scene.scene_id}_{variant}"
            tmp_dir.mkdir(parents=True, exist_ok=True)

            log.info("Generating [%s %s] (%ss, %s BPM, %s, seed=%d)...",
                     scene.scene_id, variant, scene.duration, scene.bpm, scene.key, seed)

            params = GenerationParams(
                caption=scene.prompt,
                lyrics="[Instrumental]",
                instrumental=True,
                bpm=scene.bpm,
                duration=scene.duration,
                seed=seed,
                keyscale=scene.key.split("->")[0].strip(),
            )
            config = GenerationConfig(
                batch_size=1,
                audio_format=audio_format,
                seeds=[seed],
            )
            res = generate_music(dit_handler, llm_handler, params, config, save_dir=str(tmp_dir))
            if not getattr(res, "success", False) or not getattr(res, "audios", None):
                raise RuntimeError(f"ACE-Step failed for {scene.scene_id}_{variant}: {getattr(res, 'error', 'unknown')}")

            src_audio = Path(res.audios[0]["path"])
            shutil.move(str(src_audio), str(target_path))
            shutil.rmtree(tmp_dir, ignore_errors=True)

            audio_info = get_audio_info(target_path)
            meta = {
                "scene_id": scene.scene_id,
                "title": scene.title,
                "variant": variant,
                "file": target_path.name,
                "prompt": scene.prompt,
                "model": spec["name"],
                "backend_used": model_key,
                "seed": seed,
                "duration": scene.duration,
                "bpm": scene.bpm,
                "key": scene.key,
                "license": spec["license"],
                "instrumental": True,
                **audio_info,
            }
            target_path.with_suffix(".json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
            log.info("Saved %s (%.2fs, %d bytes)", target_path.name, audio_info.get("actual_duration", 0.0), audio_info["file_size_bytes"])
            results.append(meta)

    return results


def generate_with_ace_flash(
    scenes: list[SceneTrack],
    output_dir: Path,
    variants: int,
    audio_format: str,
) -> list[dict[str, Any]]:
    """Invoke ACE-Music-V1-Flash repository if available, else raise so fallback triggers."""
    spec = MODEL_SPECS["ace-flash"]
    clone_dir = Path(spec["clone_dir"])
    if not clone_dir.exists():
        run_cmd(["git", "clone", "--depth", "1", spec["repo_url"], str(clone_dir)])

    # Check if the repo exposes an ACE-Step compatible API or CLI script.
    if (clone_dir / "acestep").is_dir():
        return generate_with_ace_step(scenes, output_dir, variants, audio_format, model_key="ace-flash")

    infer_script = next(
        (p for p in (clone_dir / "infer.py", clone_dir / "inference.py", clone_dir / "generate.py") if p.exists()),
        None,
    )
    if infer_script is None:
        raise RuntimeError(
            "ACE-Music-V1-Flash repo API layout changed (no acestep/ or infer.py found). "
            "Triggering graceful fallback."
        )

    results: list[dict[str, Any]] = []
    for scene in scenes:
        for v_idx in range(1, variants + 1):
            variant = f"v{v_idx}"
            seed = scene.base_seed + (v_idx - 1) * 100
            target_path = output_dir / f"{scene.scene_id}_{variant}.{audio_format}"
            cmd = [
                sys.executable,
                str(infer_script),
                "--prompt", scene.prompt,
                "--duration", str(scene.duration),
                "--seed", str(seed),
                "--output", str(target_path),
            ]
            run_cmd(cmd, cwd=str(clone_dir))
            if not target_path.exists():
                raise RuntimeError(f"Expected output missing after ACE-Flash run: {target_path}")

            audio_info = get_audio_info(target_path)
            meta = {
                "scene_id": scene.scene_id,
                "title": scene.title,
                "variant": variant,
                "file": target_path.name,
                "prompt": scene.prompt,
                "model": spec["name"],
                "backend_used": "ace-flash",
                "seed": seed,
                "duration": scene.duration,
                "bpm": scene.bpm,
                "key": scene.key,
                "license": spec["license"],
                "instrumental": True,
                **audio_info,
            }
            target_path.with_suffix(".json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
            results.append(meta)
    return results


def generate_with_musicgen_fallback(
    scenes: list[SceneTrack],
    output_dir: Path,
    variants: int,
    audio_format: str,
) -> list[dict[str, Any]]:
    """Graceful reliable fallback using facebook/musicgen-small via transformers."""
    import numpy as np
    import soundfile as sf
    import torch
    from transformers import AutoProcessor, MusicgenForConditionalGeneration

    spec = MODEL_SPECS["musicgen-small"]
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32

    log.info("Loading fallback model %s on %s (%s)...", spec["name"], device, dtype)
    processor = AutoProcessor.from_pretrained(spec["name"])
    model = MusicgenForConditionalGeneration.from_pretrained(spec["name"], torch_dtype=dtype).to(device)
    model.eval()
    sr = int(model.config.audio_encoder.sampling_rate)
    # MusicGen generates ~50 tokens per second of audio.
    tokens_per_sec = int(getattr(model.config.audio_encoder, "frame_rate", 50))

    results: list[dict[str, Any]] = []
    for scene in scenes:
        for v_idx in range(1, variants + 1):
            variant = f"v{v_idx}"
            seed = scene.base_seed + (v_idx - 1) * 100
            target_path = output_dir / f"{scene.scene_id}_{variant}.{audio_format}"

            torch.manual_seed(seed)
            if device == "cuda":
                torch.cuda.manual_seed_all(seed)

            max_new_tokens = min(int(scene.duration * tokens_per_sec), 1500)
            log.info(
                "Generating fallback [%s %s] (%ss, %d tokens, seed=%d)...",
                scene.scene_id, variant, scene.duration, max_new_tokens, seed,
            )

            inputs = processor(text=[scene.prompt], padding=True, return_tensors="pt").to(device)
            with torch.inference_mode():
                audio_values = model.generate(
                    **inputs,
                    max_new_tokens=max_new_tokens,
                    do_sample=True,
                    guidance_scale=3.2,
                    temperature=1.0,
                )

            wav = audio_values[0].detach().float().cpu().numpy()
            if wav.ndim == 2:
                wav = wav.T  # (samples, channels)
            # Soft peak normalization to -1 dBFS so output is clean and ready for ffmpeg loudnorm.
            peak = float(np.max(np.abs(wav))) if wav.size else 1.0
            if peak > 1e-6:
                wav = wav * (0.89 / peak)

            sf.write(str(target_path), wav, sr, subtype="PCM_16")
            audio_info = get_audio_info(target_path)
            meta = {
                "scene_id": scene.scene_id,
                "title": scene.title,
                "variant": variant,
                "file": target_path.name,
                "prompt": scene.prompt,
                "model": spec["name"],
                "backend_used": "musicgen-small-fallback",
                "seed": seed,
                "duration": scene.duration,
                "bpm": scene.bpm,
                "key": scene.key,
                "license": spec["license"],
                "instrumental": True,
                **audio_info,
            }
            target_path.with_suffix(".json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
            log.info("Saved %s (%.2fs, %d bytes)", target_path.name, audio_info.get("actual_duration", 0.0), audio_info["file_size_bytes"])
            results.append(meta)

    del model, processor
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()

    return results


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="MagicWish 2027 Colab Music Generator")
    parser.add_argument(
        "--model",
        choices=("ace-step", "ace-flash", "musicgen-small"),
        default="ace-step",
        help="Primary generation backend (default: ace-step / MIT)",
    )
    parser.add_argument("--variants", type=int, default=2, help="Number of variants per scene (default: 2)")
    parser.add_argument("--format", choices=("wav", "flac"), default="wav", help="Output audio format")
    parser.add_argument("--output-dir", default="/content/output/music", help="Output directory")
    parser.add_argument(
        "--scenes",
        nargs="*",
        default=None,
        help="Optional subset of scene_ids to generate",
    )
    parser.add_argument("--no-fallback", action="store_true", help="Disable automatic MusicGen fallback")
    parser.add_argument("--dry-run", action="store_true", help="Print plan without generating audio")
    # parse_known_args prevents crashes when run inside Colab exec / Jupyter kernels.
    args, _ = parser.parse_known_args()
    return args


def main() -> int:
    t0 = time.perf_counter()
    args = parse_args()
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    env = log_environment()
    selected = [s for s in SCENES if not args.scenes or s.scene_id in args.scenes]
    total_target_sec = sum(s.duration for s in selected)
    log.info(
        "Plan: %d scenes x %d variants (target track total: %ds / %.2f min), model=%s, format=%s, out=%s",
        len(selected), args.variants, total_target_sec, total_target_sec / 60.0, args.model, args.format, output_dir,
    )

    if args.dry_run:
        for s in selected:
            log.info("  - %s | %ds | %d BPM | %s | %s", s.scene_id, s.duration, s.bpm, s.key, s.title)
        return 0

    results: list[dict[str, Any]] = []
    used_backend = args.model

    try:
        if args.model == "ace-step":
            results = generate_with_ace_step(selected, output_dir, args.variants, args.format, "ace-step")
        elif args.model == "ace-flash":
            results = generate_with_ace_flash(selected, output_dir, args.variants, args.format)
        else:
            results = generate_with_musicgen_fallback(selected, output_dir, args.variants, args.format)
    except Exception as exc:
        log.error("Primary backend '%s' failed: %s", args.model, exc)
        if args.no_fallback or args.model == "musicgen-small":
            raise
        log.warning("Activating graceful fallback -> facebook/musicgen-small (transformers)...")
        used_backend = "musicgen-small-fallback"
        results = generate_with_musicgen_fallback(selected, output_dir, args.variants, args.format)

    manifest = {
        "project": "MagicWish 2027",
        "requested_model": args.model,
        "used_backend": used_backend,
        "environment": env,
        "total_target_duration_sec": total_target_sec,
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "tracks": results,
    }
    manifest_path = output_dir / "music_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    log.info("Done! Generated %d files in %.1fs. Manifest: %s", len(results), manifest["elapsed_sec"], manifest_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
