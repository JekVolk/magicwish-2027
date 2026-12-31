#!/usr/bin/env python3
"""MagicWish 2027 — Batch Background Cutout with BiRefNet / rembg.

Runs on Google Colab GPU (or CPU fallback) to cleanly remove backgrounds from
photos in /content/input/photos/ and output feathered RGBA PNGs to /content/output/cutouts/.
"""

from __future__ import annotations

import argparse
import importlib.metadata
import json
import logging
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageFilter, ImageOps

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("magicwish.cutout")

SUPPORTED_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}


def log_environment() -> dict[str, Any]:
    info: dict[str, Any] = {"python": sys.version.split()[0], "packages": {}}
    for pkg in ("rembg", "onnxruntime", "onnxruntime-gpu", "PIL", "pillow", "numpy", "torch"):
        try:
            info["packages"][pkg] = importlib.metadata.version(pkg)
        except importlib.metadata.PackageNotFoundError:
            info["packages"][pkg] = None
    try:
        import onnxruntime as ort

        info["ort_providers"] = ort.get_available_providers()
    except Exception:
        info["ort_providers"] = []
    log.info("Environment: %s", json.dumps(info, ensure_ascii=False))
    return info


def feather_alpha(rgba: Image.Image, feather_px: float = 1.4, erode_px: int = 1) -> Image.Image:
    """Apply subtle alpha choke + Gaussian feather on the edge band to remove color halos."""
    rgba = rgba.convert("RGBA")
    r, g, b, a = rgba.split()
    alpha = a

    if erode_px > 0:
        size = max(3, erode_px * 2 + 1)
        alpha = alpha.filter(ImageFilter.MinFilter(size=size))

    if feather_px > 0:
        blurred = alpha.filter(ImageFilter.GaussianBlur(radius=feather_px))
        # Keep solid interior opaque while smoothing boundary transition smoothly.
        orig_arr = np.asarray(alpha, dtype=np.float32)
        blur_arr = np.asarray(blurred, dtype=np.float32)
        # Preserve interior (>245) and clean background (<6) to prevent fogging.
        edge_mask = (orig_arr >= 6.0) & (orig_arr <= 245.0)
        out_arr = np.where(edge_mask, blur_arr, orig_arr)
        # Also soften the 1px halo just inside the silhouette slightly via blend.
        out_arr = np.clip(0.85 * blur_arr + 0.15 * out_arr, 0, 255)
        out_arr[out_arr < 4.0] = 0.0
        alpha = Image.fromarray(out_arr.astype(np.uint8), mode="L")

    return Image.merge("RGBA", (r, g, b, alpha))


def create_session(preferred_model: str):
    from rembg import new_session

    providers = None
    try:
        import onnxruntime as ort

        avail = ort.get_available_providers()
        if "CUDAExecutionProvider" in avail:
            providers = ["CUDAExecutionProvider", "CPUExecutionProvider"]
        else:
            providers = ["CPUExecutionProvider"]
    except Exception:
        providers = None

    candidates = [preferred_model]
    if preferred_model != "isnet-general-use":
        candidates.append("isnet-general-use")

    last_err: Exception | None = None
    for model_name in candidates:
        try:
            log.info("Initializing rembg session with model='%s' providers=%s ...", model_name, providers)
            kwargs = {"providers": providers} if providers else {}
            session = new_session(model_name, **kwargs)
            return session, model_name
        except Exception as exc:
            last_err = exc
            log.warning("Model '%s' unavailable (%s); trying fallback...", model_name, exc)

    raise RuntimeError(f"Failed to initialize any rembg model: {last_err}")


def process_images(
    input_dir: Path,
    output_dir: Path,
    model: str,
    feather_px: float,
    erode_px: int,
    alpha_matting: bool,
    trim: bool,
) -> list[dict[str, Any]]:
    from rembg import remove

    files = sorted(p for p in input_dir.iterdir() if p.is_file() and p.suffix.lower() in SUPPORTED_EXTS)
    if not files:
        log.warning("No input images found in %s (supported: %s)", input_dir, sorted(SUPPORTED_EXTS))
        return []

    session, active_model = create_session(model)
    results: list[dict[str, Any]] = []

    for src in files:
        t0 = time.perf_counter()
        log.info("Cutting out %s ...", src.name)
        with Image.open(src) as img:
            img = ImageOps.exif_transpose(img).convert("RGB")
            orig_w, orig_h = img.size

            cut = remove(
                img,
                session=session,
                alpha_matting=alpha_matting,
                alpha_matting_foreground_threshold=240,
                alpha_matting_background_threshold=10,
                alpha_matting_erode_size=8,
            )
            if not isinstance(cut, Image.Image):
                from io import BytesIO

                cut = Image.open(BytesIO(cut))

            cut = feather_alpha(cut, feather_px=feather_px, erode_px=erode_px)

            bbox = cut.getbbox()
            if trim and bbox:
                pad = 8
                crop_box = (
                    max(0, bbox[0] - pad),
                    max(0, bbox[1] - pad),
                    min(cut.width, bbox[2] + pad),
                    min(cut.height, bbox[3] + pad),
                )
                cut = cut.crop(crop_box)

            alpha_arr = np.asarray(cut.split()[-1], dtype=np.uint8)
            coverage = float(np.mean(alpha_arr > 16))

            dst = output_dir / f"{src.stem}.png"
            cut.save(dst, format="PNG", optimize=True)

            entry = {
                "source": src.name,
                "output": dst.name,
                "model": active_model,
                "orig_size": [orig_w, orig_h],
                "out_size": [cut.width, cut.height],
                "alpha_coverage": round(coverage, 4),
                "file_size_bytes": dst.stat().st_size,
                "elapsed_sec": round(time.perf_counter() - t0, 2),
            }
            log.info(
                "Saved %s (%dx%d, alpha=%.1f%%, %.2fs)",
                dst.name, cut.width, cut.height, coverage * 100.0, entry["elapsed_sec"],
            )
            results.append(entry)

    return results


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="MagicWish 2027 Batch BiRefNet Background Cutout")
    parser.add_argument("--input-dir", default="/content/input/photos", help="Folder with source photos")
    parser.add_argument("--output-dir", default="/content/output/cutouts", help="Folder for RGBA PNG cutouts")
    parser.add_argument(
        "--model",
        default="birefnet-general",
        choices=("birefnet-general", "birefnet-portrait", "isnet-general-use", "u2net"),
        help="Preferred rembg model (falls back to isnet-general-use)",
    )
    parser.add_argument("--feather", type=float, default=1.4, help="Alpha edge feather radius in pixels")
    parser.add_argument("--erode", type=int, default=1, help="Subtle edge choke pixels before feathering")
    parser.add_argument("--alpha-matting", action="store_true", help="Enable pymatting refinement (slower)")
    parser.add_argument("--trim", action="store_true", help="Tightly crop transparent borders (+8px padding)")
    args, _ = parser.parse_known_args()
    return args


def main() -> int:
    t0 = time.perf_counter()
    args = parse_args()
    input_dir = Path(args.input_dir)
    output_dir = Path(args.output_dir)
    input_dir.mkdir(parents=True, exist_ok=True)
    output_dir.mkdir(parents=True, exist_ok=True)

    env = log_environment()
    results = process_images(
        input_dir=input_dir,
        output_dir=output_dir,
        model=args.model,
        feather_px=args.feather,
        erode_px=args.erode,
        alpha_matting=args.alpha_matting,
        trim=args.trim,
    )

    manifest = {
        "project": "MagicWish 2027",
        "requested_model": args.model,
        "environment": env,
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "cutouts": results,
    }
    manifest_path = output_dir / "cutouts_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    log.info("Done! Processed %d images in %.1fs. Manifest: %s", len(results), manifest["elapsed_sec"], manifest_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
