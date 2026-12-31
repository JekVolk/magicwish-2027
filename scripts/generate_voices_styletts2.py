"""Synthesizes 10 expressive open-source Ukrainian voice greetings via
patriotyk/styletts2-ukrainian (Hugging Face Space API) and encodes crisp
MP3 + OGG files directly into website/assets/audio/voice/.

Zero Colab GPU usage! Uses real Ukrainian studio actor voices.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

from gradio_client import Client


ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "assets" / "audio_raw" / "voice"
OUT_DIR = ROOT / "website" / "assets" / "audio" / "voice"

LINES = [
    ("intro", "Інна Гелевера", 1.0, "З Новим 2027 роком! Нехай цього року світла, сміху й тепла буде через край!"),
    ("family", "Тетяна Гончарова", 1.0, "Рідні, з Новим роком! Щоб за столом завжди був сміх, у домі затишок, а над Україною мирне небо!"),
    ("grandparents", "Людмила Чиркова", 0.94, "Дорогі дідусю й бабусю, дякуємо за ваше тепло! Міцного здоров'я, спокійних ранків і частих зустрічей з онуками!"),
    ("kids", "Поліна Еккерт(хлопчик)", 1.05, "Ура! З Новим роком! Хапай санчата, кидай сніжки, погладь песика і відкривай подарунки під ялинкою!"),
    ("dev", "Роман Куліш", 1.02, "Колего, з Новим роком! Хай білди будуть зелені, прод не падає вночі, а зарплата тішить у доларах!"),
    ("gamer", "Артем Окороков", 1.04, "З новим сезоном 2027! Двісті сорок еф-пе-ес у житті, низький пінг і тільки легендарний лут!"),
    ("couples", "Катерина Потапенко", 0.98, "З Новим роком для вас двох! Більше теплих обіймів, сміливих подорожей і мрій, які здійснюються разом!"),
    ("love", "Влада Муравець", 0.98, "Хай 2027 рік подарує тобі особливу зустріч: ту саму людину, з якою тепло і легко!"),
    ("toast", "Юрій Вихованець", 1.02, "Відкриваємо шампанське! Чокаємося за мир, здоров'я, великі гроші і купу щасливих моментів!"),
    ("finale", "Інна Гелевера", 1.0, "Хай пре щастя, гроші й удача! Надсилай цю листівку своїм і запалюй святковий салют!"),
]


def main() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    client = Client("patriotyk/styletts2-ukrainian")
    manifest = []

    for gid, voice, speed, raw_text in LINES:
        print(f"[{gid}] verbalizing & synthesizing with {voice}...", flush=True)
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
            wav_out = RAW_DIR / f"voice_{gid}.wav"
            shutil.copy(audio_path, wav_out)

            mp3_out = OUT_DIR / f"voice_{gid}.mp3"
            ogg_out = OUT_DIR / f"voice_{gid}.ogg"
            subprocess.run(
                [
                    "ffmpeg", "-y", "-i", str(wav_out),
                    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
                    "-ar", "44100", "-ac", "1", "-b:a", "96k",
                    str(mp3_out),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            subprocess.run(
                [
                    "ffmpeg", "-y", "-i", str(wav_out),
                    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
                    "-ar", "44100", "-ac", "1", "-c:a", "libvorbis", "-q:a", "4",
                    str(ogg_out),
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            rec = {
                "id": gid,
                "voice": voice,
                "model": "patriotyk/styletts2-ukrainian",
                "text": raw_text,
                "mp3": f"assets/audio/voice/voice_{gid}.mp3",
                "ogg": f"assets/audio/voice/voice_{gid}.ogg",
                "mp3_bytes": mp3_out.stat().st_size,
                "ogg_bytes": ogg_out.stat().st_size,
            }
            manifest.append(rec)
            print(f"  OK -> {mp3_out.name} ({rec['mp3_bytes']} bytes)", flush=True)
        except Exception as exc:
            print(f"  ERROR [{gid}]: {exc}", flush=True)

    (OUT_DIR / "manifest.json").write_text(
        json.dumps({"model": "patriotyk/styletts2-ukrainian", "items": manifest}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"DONE: {len(manifest)}/{len(LINES)} voice greetings exported.")


if __name__ == "__main__":
    main()
