"""Builds production/manifest.json and website/data/assets-manifest.json
documenting every visual & audio asset (model, license, path, size, status).
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
LAYERS_DIR = ROOT / "website" / "assets" / "layers"
AUDIO_DIR = ROOT / "website" / "assets" / "audio"


def main() -> None:
    assets: list[dict] = []

    if LAYERS_DIR.exists():
        for f in sorted(LAYERS_DIR.glob("*.webp")):
            stem = f.stem
            is_mob = stem.endswith("-mob")
            is_prop = stem.startswith("prop-")
            scene_id = "shared" if is_prop else stem.split("-")[0]
            assets.append({
                "id": stem,
                "category": "prop_rgba" if is_prop else ("scene_mobile" if is_mob else "scene_desktop"),
                "scene_id": scene_id,
                "model": "Nano Banana (native image-generator) + OpenCV chroma-key" if is_prop else "Nano Banana (native image-generator) + PIL Lanczos WebP",
                "license": "Generated project asset (non-exclusive project use)",
                "version": "1.0.0",
                "status": "approved",
                "optimized_path": f"assets/layers/{f.name}",
                "bytes": f.stat().st_size,
            })

    if AUDIO_DIR.exists():
        for f in sorted(AUDIO_DIR.rglob("*")):
            if not f.is_file() or f.suffix.lower() not in (".mp3", ".ogg", ".wav"):
                continue
            rel = f.relative_to(ROOT / "website").as_posix()
            stem = f.stem
            is_music = "music/" in rel or stem.startswith("scene_")
            meta_file = ROOT / "assets" / "audio_raw" / ("music" if is_music else "sfx") / f"{stem}.json"
            model_name = "local-procedural-synth-v1"
            license_name = "Project-generated procedural audio (CC0-compatible)"
            if meta_file.exists():
                try:
                    m = json.loads(meta_file.read_text(encoding="utf-8"))
                    model_name = m.get("model", model_name)
                    license_name = m.get("license", license_name)
                except Exception:
                    pass
            assets.append({
                "id": f"{stem}_{f.suffix.lstrip('.')}",
                "category": "music" if is_music else "sfx",
                "format": f.suffix.lstrip("."),
                "model": model_name,
                "license": license_name,
                "version": "1.0.0",
                "status": "approved",
                "optimized_path": rel,
                "bytes": f.stat().st_size,
            })

    manifest = {
        "project": "MagicWish 2027",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_assets": len(assets),
        "total_bytes": sum(a["bytes"] for a in assets),
        "total_mb": round(sum(a["bytes"] for a in assets) / (1024 * 1024), 2),
        "assets": assets,
    }

    for target in (ROOT / "production" / "manifest.json", ROOT / "website" / "data" / "assets-manifest.json"):
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"Manifest built: {manifest['total_assets']} assets ({manifest['total_mb']} MB)")


if __name__ == "__main__":
    main()
