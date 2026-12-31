#!/usr/bin/env python3
"""MagicWish 2027 - Ukrainian New Year Song Generator (WITH VOCALS) for Google Colab T4.

Uses ACE-Music/ACE-Step-1.5 (open-source MIT) with silent HF_TOKEN env var.
Generates a joyful ~90s Ukrainian New Year song with wishes, jingle bells,
warm piano, acoustic guitar & uplifting orchestral chorus.

Never prints HF_TOKEN!
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

OUT_DIR = Path("/content/output/song")
OUT_DIR.mkdir(parents=True, exist_ok=True)

LYRICS_UK = """[Intro - gentle sleigh bells, celesta, sparkling jingle]
Дзінь-дзінь, дзінь-дзінь, сніг кружляє в небі,
Дзінь-дзінь, дзінь-дзінь, світло йде до тебе!

[Verse 1 - warm felt piano, cozy smile]
У минуле йде зима тривожна й темна,
Кожна свічка у вікні горить не дарма.
Зібрались рідні разом за столом,
Дім наповнився гірляндами й теплом.

[Pre-Chorus - rising warm strings, gentle shaker]
Опівночі загадуємо знов,
Про мирне небо, віру і любов!

[Chorus - joyful upbeat orchestral pop, jingle bells, group claps]
З Новим дві тисячі двадцять сьомим!
Хай щастя увійде в кожен дім!
Здоров'я, миру, грошей і тепла,
Щоб кожна мрія світлою була!
Дзінь-дзінь, салюти грають в вишині,
Сміються діти, світяться вогні!

[Verse 2 - bouncy rhythm, cozy guitar & bells]
Хай у дворі летять дзвінкі санчата,
Песик махає хвостом біля хати.
В келихах іскриться золоте вино,
Нам разом світло, тепло і смішно!

[Bridge - dreamy harp & chimes, then joyful swell]
Хай всі тривоги тануть наче сніг,
І добрий рік лунає дзвінкий сміх!

[Final Chorus - triumphant holiday finale, brass, sleigh bells, sparkle]
З Новим дві тисячі двадцять сьомим!
Хай щастя увійде в кожен дім!
Здоров'я, миру, грошей і тепла,
Щоб Україна квітла й розцвіла!
Дзінь-дзінь, дзінь-дзінь — новий наш добрий рік!
"""

STYLE_PROMPT = (
    "Joyful warm Ukrainian New Year holiday pop orchestral song, catchy festive jingle bells intro, "
    "bright clear warm female and choir vocal harmony singing in Ukrainian, acoustic guitar, felt piano, "
    "lush joyful strings, subtle hand claps, celesta sparkle, celebratory brass swell on chorus, "
    "clean studio acoustic mix, smooth warm highs, 112 BPM, major key D major, uplifting heartwarming feel"
)


def main() -> None:
    print("Starting ACE-Step-1.5 Ukrainian New Year song generation...", flush=True)
    hf_tok = os.environ.get("HF_TOKEN", "")
    print(f"HF_TOKEN present: {'YES' if hf_tok else 'NO'}", flush=True)

    # Save lyrics & metadata
    meta = {
        "title": "Світло 2027 (Новорічний джингл із побажаннями)",
        "duration_target_s": 90,
        "bpm": 112,
        "key": "D major",
        "style": STYLE_PROMPT,
        "lyrics": LYRICS_UK,
        "model": "ACE-Step/Ace-Step1.5",
    }
    (OUT_DIR / "song_meta.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")

    # Install ACE-Step-1.5 cleanly
    repo_dir = Path("/content/ACE-Step-1.5")
    if not repo_dir.exists():
        subprocess.run(
            ["git", "clone", "--depth", "1", "https://github.com/ACE-Step/ACE-Step-1.5.git", str(repo_dir)],
            check=True,
        )
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-e", str(repo_dir)], check=False)
    subprocess.run(
        [
            sys.executable, "-m", "pip", "install", "-q",
            "loguru", "soundfile", "huggingface_hub", "einops", "accelerate",
            "diffusers", "transformers", "torchaudio", "pyyaml", "tqdm", "scipy",
            "pydantic", "diskcache", "toml", "modelscope",
        ],
        check=False,
    )
    req_file = repo_dir / "requirements.txt"
    if req_file.exists():
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-r", str(req_file)], check=False)

    # Configure HF token in environment only (never logged)
    if hf_tok:
        os.environ["HUGGING_FACE_HUB_TOKEN"] = hf_tok

    sys.path.insert(0, str(repo_dir))
    t0 = time.time()

    try:
        from acestep.handler import AceStepHandler
        from acestep.inference import GenerationParams, GenerationConfig, generate_music

        dit = AceStepHandler()
        dit.initialize_service(
            project_root=str(repo_dir),
            config_path="acestep-v15-turbo",
            device="cuda",
        )
        params = GenerationParams(
            task_type="text2music",
            caption=STYLE_PROMPT,
            lyrics=LYRICS_UK,
            vocal_language="uk",
            bpm=112,
            keyscale="D major",
            duration=90.0,
            thinking=False,
            inference_steps=8,
            seed=2027,
        )
        config = GenerationConfig(
            batch_size=1,
            audio_format="wav",
        )
        result = generate_music(dit, None, params, config, save_dir=str(OUT_DIR))
        print(f"ACE-Step generation finished in {time.time() - t0:.1f}s -> {result}", flush=True)
    except Exception as exc:
        print(f"ACE-Step error: {exc}", flush=True)
        raise

    # List & zip output files for single-file colab download
    files = sorted(p.name for p in OUT_DIR.iterdir())
    print("OUTPUT FILES:", files, flush=True)
    import shutil
    zip_base = "/content/song_2027"
    shutil.make_archive(zip_base, "zip", str(OUT_DIR))
    print(f"ARCHIVE READY: {zip_base}.zip ({Path(zip_base + '.zip').stat().st_size} bytes)", flush=True)


if __name__ == "__main__":
    main()
