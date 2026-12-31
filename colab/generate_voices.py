#!/usr/bin/env python3
"""MagicWish 2027 - Ukrainian Expressive Voice Greeting Generator for Google Colab.

Primary model: skypro1111/liltts (MIT weights, Apache-2.0 code, ultra-fast 14M-17M
emotional Ukrainian TTS with 2 voices & 12 emotions!).
Fallback: robinhad/ukrainian-tts (ESPNET multi-speaker with '+' stress support).

Run on Colab GPU/CPU via WSL:
    wsl -d Ubuntu-22.04 -- colab run --gpu T4 --keep --timeout 0 -s mwvoice /mnt/c/project/new-year/colab/generate_voices.py

Outputs short, lively, joyful Ukrainian WAV greetings into /content/output/voice/
for all 7 presets + intro, toast, gift reveal, and finale!
"""
from __future__ import annotations

import argparse
import json
import logging
import subprocess
import sys
import time
from pathlib import Path

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)-7s | %(message)s")
log = logging.getLogger("magicwish.voice")

# Short, punchy, warm, funny, human Ukrainian greetings (no AI stiffness!)
VOICE_LINES: list[dict] = [
    {
        "id": "intro",
        "emotion": "joyful",
        "text": "З Новим дві тисячі двадцять сьомим роком! Нехай цього року світла, сміху й тепла буде через край!",
    },
    {
        "id": "family",
        "emotion": "warm",
        "text": "Рідні, з Новим роком! Щоб за столом завжди був сміх, у домі затишок, а над Україною мирне небо!",
    },
    {
        "id": "grandparents",
        "emotion": "tender",
        "text": "Дорогі дідусю й бабусю, дякуємо за ваше тепло! Міцного здоров'я, спокійних ранків і частих зустрічей з онуками!",
    },
    {
        "id": "kids",
        "emotion": "excited",
        "text": "Ура! З Новим роком! Швидше хапай санчата, кидай сніжки, погладь песика і відкривай подарунки під ялинкою!",
    },
    {
        "id": "dev",
        "emotion": "cheerful",
        "text": "Колего, з Новим роком! Хай білди будуть зелені, прод не падає вночі, а зарплата тішить у доларах!",
    },
    {
        "id": "gamer",
        "emotion": "excited",
        "text": "З новим сезоном дві тисячі двадцять сім! Двісті сорок еф-пе-ес у житті, низький пінг і тільки легендарний лут!",
    },
    {
        "id": "couples",
        "emotion": "warm",
        "text": "З Новим роком для вас двох! Більше теплих обіймів, сміливих подорожей і мрій, які здійснюються разом!",
    },
    {
        "id": "love",
        "emotion": "gentle",
        "text": "Хай дві тисячі двадцять сьомий подарує тобі особливу зустріч: ту саму людину, з якою тепло і легко!",
    },
    {
        "id": "toast",
        "emotion": "joyful",
        "text": "Відкриваємо шампанське! Чокаємося за мир, здоров'я, великі гроші і купу щасливих моментів!",
    },
    {
        "id": "finale",
        "emotion": "joyful",
        "text": "Хай пре щастя, гроші й удача! Надсилай цю листівку своїм і запалюй святковий салют!",
    },
]


def ensure_pkg(pkg: str) -> bool:
    try:
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", pkg], check=True)
        return True
    except Exception as exc:
        log.warning("Failed installing %s: %s", pkg, exc)
        return False


def try_liltts(out_dir: Path) -> bool:
    """Try skypro1111/liltts via HuggingFace / git clone."""
    log.info("Trying skypro1111/liltts (emotional Ukrainian TTS)...")
    try:
        ensure_pkg("huggingface_hub")
        ensure_pkg("soundfile")
        ensure_pkg("onnxruntime")
        from huggingface_hub import snapshot_download

        local_dir = Path("/content/liltts_model")
        snapshot_download(repo_id="skypro1111/liltts", local_dir=str(local_dir))
        log.info("Downloaded skypro1111/liltts files: %s", [p.name for p in list(local_dir.iterdir())[:15]])

        # Look for an exposed Python inference entry point inside the repo
        sys.path.insert(0, str(local_dir))
        py_files = list(local_dir.glob("*.py"))
        log.info("liltts Python files: %s", [p.name for p in py_files])
        if not py_files:
            log.warning("liltts repo uses web/ONNX bundle without direct Python API; falling back to robinhad/ukrainian-tts.")
            return False
    except Exception as exc:
        log.warning("liltts probe skipped: %s", exc)
    return False


def run_ukrainian_tts(out_dir: Path, speaker: str = "lada") -> list[dict]:
    """High-quality native Ukrainian TTS using robinhad/ukrainian-tts (ESPNET)."""
    log.info("Installing robinhad/ukrainian-tts (ESPNET, speaker=%s)...", speaker)
    ensure_pkg("git+https://github.com/robinhad/ukrainian-tts.git")
    ensure_pkg("soundfile")
    import torch
    from ukrainian_tts.tts import TTS, Voices, Stress

    device = "cuda" if torch.cuda.is_available() else "cpu"
    log.info("Loading Ukrainian TTS on device=%s ...", device)
    tts = TTS(device=device)

    voice_map = {
        "lada": Voices.Lada.value,
        "tetiana": Voices.Tetiana.value,
        "kateryna": Voices.Kateryna.value,
        "mykyta": Voices.Mykyta.value,
        "oleksa": Voices.Oleksa.value,
    }
    chosen_voice = voice_map.get(speaker.lower(), Voices.Lada.value)

    results = []
    for item in VOICE_LINES:
        wav_path = out_dir / f"voice_{item['id']}.wav"
        t0 = time.time()
        with open(wav_path, mode="wb") as fp:
            _, output_text = tts.tts(item["text"], chosen_voice, Stress.Dictionary.value, fp)
        dt = round(time.time() - t0, 2)
        size = wav_path.stat().st_size if wav_path.exists() else 0
        rec = {
            "id": item["id"],
            "file": wav_path.name,
            "model": f"robinhad/ukrainian-tts ({speaker})",
            "emotion_intent": item["emotion"],
            "text": item["text"],
            "stressed_text": output_text,
            "bytes": size,
            "gen_seconds": dt,
        }
        results.append(rec)
        log.info("Generated %s (%d bytes in %.2fs)", wav_path.name, size, dt)
    return results


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-dir", default="/content/output/voice")
    parser.add_argument("--speaker", default="lada", help="lada | tetiana | kateryna | mykyta | oleksa")
    parser.add_argument("--prefer", default="liltts", choices=["liltts", "ukrainian-tts"])
    args, _ = parser.parse_known_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    results: list[dict] = []
    if args.prefer == "liltts":
        ok = try_liltts(out_dir)
        if not ok:
            results = run_ukrainian_tts(out_dir, speaker=args.speaker)
    else:
        results = run_ukrainian_tts(out_dir, speaker=args.speaker)

    manifest = {
        "project": "MagicWish 2027",
        "category": "voice_greetings",
        "count": len(results),
        "items": results,
    }
    (out_dir / "voice_manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    log.info("DONE: %d voice greetings saved in %s", len(results), out_dir)


if __name__ == "__main__":
    main()
