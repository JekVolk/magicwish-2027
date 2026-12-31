"""Image processor & chroma-key cutout pipeline for MagicWish 2027.

Converts raw scene JPG/PNGs into optimized desktop (1920x1080) & mobile (960x540)
WebPs, and extracts clean alpha-matted RGBA WebPs from solid chroma backgrounds
(#00FF00 green, #FF00FF magenta, or black-screen glow assets) with despill.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
ORIG_DIR = ROOT / "assets" / "originals"
OUT_DIR = ROOT / "website" / "assets" / "layers"


def export_base(src: Path, out_name: str, desktop_size=(1920, 1080), mobile_size=(1024, 576)) -> list[dict]:
    """Export opaque 16:9 scene plate in desktop and mobile WebP."""
    img = Image.open(src).convert("RGB")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    results = []

    # Gentle unsharp mask after Lanczos upscale keeps snowy rooftops crisp
    desk = img.resize(desktop_size, Image.Resampling.LANCZOS).filter(
        ImageFilter.UnsharpMask(radius=1.1, percent=45, threshold=3)
    )
    desk_path = OUT_DIR / f"{out_name}.webp"
    desk.save(desk_path, "WEBP", quality=82, method=5)
    results.append({"file": desk_path.name, "size": list(desktop_size), "bytes": desk_path.stat().st_size})

    mob = img.resize(mobile_size, Image.Resampling.LANCZOS)
    mob_path = OUT_DIR / f"{out_name}-mob.webp"
    mob.save(mob_path, "WEBP", quality=78, method=5)
    results.append({"file": mob_path.name, "size": list(mobile_size), "bytes": mob_path.stat().st_size})
    return results


def chroma_key_rgba(src: Path, key_mode: str = "auto", trim: bool = True, max_side: int = 1280) -> Image.Image:
    """Extract clean RGBA cutout using HSV distance + edge despill + morphological smoothing."""
    bgr = cv2.imread(str(src), cv2.IMREAD_COLOR)
    if bgr is None:
        raise FileNotFoundError(src)
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB).astype(np.float32)

    if key_mode == "auto":
        # Sample the four corner 16x16 patches to detect dominant backdrop color
        h, w, _ = rgb.shape
        patches = np.concatenate([
            rgb[:16, :16].reshape(-1, 3),
            rgb[:16, w - 16 :].reshape(-1, 3),
            rgb[h - 16 :, :16].reshape(-1, 3),
            rgb[h - 16 :, w - 16 :].reshape(-1, 3),
        ], axis=0)
        med = np.median(patches, axis=0)
        if med[1] > 140 and med[0] < 120 and med[2] < 120:
            key_mode = "green"
        elif med[2] > 140 and med[0] < 120 and med[1] < 120:
            key_mode = "blue"
        elif med[0] > 140 and med[2] > 140 and med[1] < 120:
            key_mode = "magenta"
        elif np.mean(med) < 35:
            key_mode = "black"
        else:
            key_mode = "white"

    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]

    if key_mode == "green":
        # Excess green dominance relative to max(R, B)
        diff = g - np.maximum(r, b)
        alpha = np.clip(1.0 - (diff - 22.0) / 72.0, 0.0, 1.0)
        # Keep bright warm amber garland bulbs strictly opaque
        warm_glow = (r > 180) & (g > 130) & (b < 140)
        alpha = np.where(warm_glow, 1.0, alpha)
        # Despill green fringe on semi-transparent edges
        spill = np.maximum(0.0, g - np.maximum(r, b) * 0.92)
        g_clean = np.clip(g - spill * 0.85, 0, 255)
        rgb[:, :, 1] = g_clean

    elif key_mode == "blue":
        # Excess blue dominance relative to max(R, G) (great for golden fur & red scarves!)
        diff = b - np.maximum(r, g)
        alpha = np.clip(1.0 - (diff - 24.0) / 78.0, 0.0, 1.0)
        # Despill blue halo on fur edges
        spill = np.maximum(0.0, b - np.maximum(r, g) * 0.88)
        rgb[:, :, 2] = np.clip(b - spill * 0.9, 0, 255)

    elif key_mode == "magenta":
        # Excess magenta dominance (high R & B, low G)
        diff = np.minimum(r, b) - g
        alpha = np.clip(1.0 - (diff - 25.0) / 75.0, 0.0, 1.0)
        # Despill purple/pink fringe
        max_bg = np.maximum(g, np.minimum(r, b) * 0.88)
        is_edge = (alpha < 0.99) & (diff > 5)
        rgb[:, :, 0] = np.where(is_edge, np.minimum(r, g + (r - g) * 0.35), r)
        rgb[:, :, 2] = np.where(is_edge, np.minimum(b, max_bg), b)
        # Also remove magenta tint in very bright edges
        r_m = rgb[:, :, 0]
        b_m = rgb[:, :, 2]
        halo = (b_m > g + 30) & (r_m > g + 20) & (alpha > 0.05) & (alpha < 0.95)
        rgb[:, :, 2] = np.where(halo, g * 0.9, b_m)

    elif key_mode == "black":
        # Luminance-based alpha for glowing elements (lanterns, sparks)
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        alpha = np.clip((lum - 14.0) / 145.0, 0.0, 1.0)
        # Un-premultiply slightly to preserve warm glow saturation
        safe_a = np.maximum(alpha, 0.08)
        rgb = np.clip(rgb / safe_a[:, :, None], 0, 255)

    else:  # white
        dist = 255.0 - np.minimum(np.minimum(r, g), b)
        alpha = np.clip((dist - 14.0) / 48.0, 0.0, 1.0)

    # Smooth alpha slightly to remove JPEG compression speckles
    a_u8 = (np.clip(alpha, 0.0, 1.0) * 255).astype(np.uint8)
    if key_mode in ("green", "blue", "magenta"):
        # Clean stray specks
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        a_u8 = cv2.morphologyEx(a_u8, cv2.MORPH_OPEN, kernel)
        # Slight edge feather
        a_u8 = cv2.GaussianBlur(a_u8, (3, 3), 0.7)

    # Zero RGB strictly where alpha == 0 for cleaner WebP compression
    rgba = np.dstack([rgb.astype(np.uint8), a_u8])
    rgba[a_u8 <= 2, :3] = 0

    out = Image.fromarray(rgba, mode="RGBA")
    if trim:
        bbox = out.getbbox()
        if bbox:
            pad = 12
            x0 = max(0, bbox[0] - pad)
            y0 = max(0, bbox[1] - pad)
            x1 = min(out.width, bbox[2] + pad)
            y1 = min(out.height, bbox[3] + pad)
            out = out.crop((x0, y0, x1, y1))

    if max(out.width, out.height) > max_side:
        scale = max_side / float(max(out.width, out.height))
        out = out.resize((int(out.width * scale), int(out.height * scale)), Image.Resampling.LANCZOS)
    return out


def export_prop(src: Path, out_name: str, key_mode: str = "auto", trim: bool = True, max_side: int = 1280) -> dict:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rgba = chroma_key_rgba(src, key_mode=key_mode, trim=trim, max_side=max_side)
    out_path = OUT_DIR / f"{out_name}.webp"
    rgba.save(out_path, "WEBP", quality=86, method=5, alpha_quality=92)
    return {
        "file": out_path.name,
        "size": [rgba.width, rgba.height],
        "bytes": out_path.stat().st_size,
        "key_mode": key_mode,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--report", action="store_true", help="Write layers report JSON")
    args = parser.parse_args()

    scenes = [
        ("s1_scene_raw.jpg", "s1-scene"),
        ("s2_scene_raw.jpg", "s2-scene"),
        ("s3_scene_raw.jpg", "s3-scene"),
        ("s4_scene_raw.jpg", "s4-scene"),
        ("s5_scene_raw.jpg", "s5-scene"),
        ("s6_scene_raw.jpg", "s6-scene"),
        ("s7_scene_raw.jpg", "s7-scene"),
    ]
    props = [
        ("prop_pine_frame_raw.jpg", "prop-pine-frame", "green", False, 1920),
        ("prop_gifts_sled_raw.jpg", "prop-gifts-sled", "magenta", True, 960),
        ("prop_happy_dog_raw.jpg", "prop-happy-dog", "blue", True, 720),
        ("prop_champagne_raw.jpg", "prop-champagne", "magenta", True, 760),
        ("prop_olivier_raw.jpg", "prop-olivier", "magenta", True, 680),
        ("prop_wish_lantern_raw.jpg", "prop-wish-lantern", "black", True, 640),
    ]

    report = {"scenes": [], "props": [], "missing": []}
    for src_name, out_name in scenes:
        src = ORIG_DIR / src_name
        if src.exists():
            res = export_base(src, out_name)
            report["scenes"].append({"source": src_name, "outputs": res})
            print(f"[scene] {out_name}: {res}")
        else:
            report["missing"].append(src_name)

    for src_name, out_name, mode, trim, max_side in props:
        src = ORIG_DIR / src_name
        if src.exists():
            res = export_prop(src, out_name, key_mode=mode, trim=trim, max_side=max_side)
            report["props"].append({"source": src_name, "output": res})
            print(f"[prop]  {out_name}: {res}")
        else:
            report["missing"].append(src_name)

    if args.report:
        rep_path = ROOT / "reports" / "image_processing_report.json"
        rep_path.parent.mkdir(parents=True, exist_ok=True)
        rep_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
