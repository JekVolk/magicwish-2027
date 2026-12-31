"""Synthesizes authentic Ukrainian studio-actor voice clips for Scene 4 surprises
and Scene 5 interactive tasks via patriotyk/styletts2-ukrainian.
Loads HF_TOKEN silently from .env without ever printing or logging it.
"""
from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

from gradio_client import Client

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "assets" / "audio_raw" / "voice"
OUT_DIR = ROOT / "website" / "assets" / "audio" / "voice"


def load_hf_token_silently() -> str | None:
    env_path = ROOT / ".env"
    if not env_path.exists():
        return None
    for raw_line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        if k.strip() == "HF_TOKEN":
            val = v.strip().strip('"').strip("'")
            return val if val else None
    return None


CLIPS = [
    (
        "surprise_1",
        "Тетяна Гончарова",
        1.01,
        "Сюрприз! Нехай у дві тисячі двадцять сьомому році буде багато приводів для щирого сміху, легких сюрпризів і теплих обіймів!",
    ),
    (
        "surprise_2",
        "Влада Муравець",
        1.0,
        "Вірний настрій і тепло! Бажаємо теплої зустрічі, яку ти запам'ятаєш надовго, і добрих друзів поруч щодня.",
    ),
    (
        "surprise_3",
        "Інна Гелевера",
        0.99,
        "Світлий дім і мандарини! Хай оселя наповнюється світлом, спокоєм, щирим сміхом і ароматом зимових мандаринів.",
    ),
    (
        "surprise_4",
        "Юрій Вихованець",
        1.0,
        "Щедрий достаток! Нового року з легкими рішеннями, сміливими мріями та щедрим достатком!",
    ),
    (
        "surprise_5",
        "Катерина Потапенко",
        0.99,
        "Мирне небо над Україною! Добрих новин, світлих ранків і яскравого дві тисячі двадцять сьомого року.",
    ),
    (
        "toast",
        "Юрій Вихованець",
        1.02,
        "За мирне небо, міцне здоров'я, щирий сміх і світлий дві тисячі двадцять сьомий рік! Ура!",
    ),
    (
        "candle_off",
        "Інна Гелевера",
        0.96,
        "Свічки приглушено. Час для затишного тосту.",
    ),
    (
        "candle_on",
        "Інна Гелевера",
        1.0,
        "Свічки знову яскраво сяють!",
    ),
    (
        "olivier",
        "Тетяна Гончарова",
        1.03,
        "Олів'є готове! Смачного Нового року!",
    ),
]


def main() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    hf_token = load_hf_token_silently()
    try:
        client = Client("patriotyk/styletts2-ukrainian", token=hf_token)
    except TypeError:
        client = Client("patriotyk/styletts2-ukrainian", hf_token=hf_token)

    ok_count = 0
    for cid, voice, speed, raw_text in CLIPS:
        mp3_out = OUT_DIR / f"voice_{cid}.mp3"
        if mp3_out.exists() and mp3_out.stat().st_size > 2000:
            print(f"[SKIP] {mp3_out.name} already exists", flush=True)
            ok_count += 1
            continue
        print(f"[{cid}] synthesizing ({voice})...", flush=True)
        try:
            verb_text = client.predict(text=raw_text, api_name="/verbalize")
        except Exception:
            verb_text = raw_text
        try:
            audio_path = client.predict(
                model_name="multi",
                text=verb_text,
                speed=speed,
                voice_name=voice,
                api_name="/synthesize",
            )
            wav_out = RAW_DIR / f"voice_{cid}.wav"
            shutil.copy(audio_path, wav_out)
            subprocess.run(
                [
                    "ffmpeg", "-y", "-i", str(wav_out),
                    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
                    "-ar", "44100", "-ac", "1", "-b:a", "96k",
                    str(mp3_out),
                ],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            print(f"  OK -> {mp3_out.name} ({mp3_out.stat().st_size} bytes)", flush=True)
            ok_count += 1
        except Exception as exc:
            print(f"  ERROR [{cid}]: {exc}", flush=True)
    print(f"DONE: {ok_count}/{len(CLIPS)} clips ready.", flush=True)


if __name__ == "__main__":
    main()
