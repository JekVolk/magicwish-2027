"""Synthesizes ALL 10 rich, warm, authentic Ukrainian studio-actor voice greetings
via patriotyk/styletts2-ukrainian (Hugging Face Space API), loading HF_TOKEN
silently from C:\\project\\new-year\\.env without ever printing or logging it.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

from gradio_client import Client


ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "assets" / "audio_raw" / "voice"
OUT_DIR = ROOT / "website" / "assets" / "audio" / "voice"


def load_hf_token_silently() -> str | None:
    """Reads HF_TOKEN directly from .env into memory only. Never prints value."""
    tok = os.environ.get("HF_TOKEN")
    if tok:
        return tok.strip()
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


# Richer, warmer, more soulful & witty Ukrainian New Year greetings (10-15s each)
LINES = [
    (
        "intro",
        "Інна Гелевера",
        0.98,
        "З прийдешнім дві тисячі двадцять сьомим роком! Нехай усе важке, тривожне й темне назавжди лишиться у минулому році. А новий рік відкриє двері до миру, внутрішнього спокою, щедрого світла та добрих новин у кожній українській оселі.",
    ),
    (
        "family",
        "Тетяна Гончарова",
        0.98,
        "Рідні мої, з Новим дві тисячі двадцять сьомим роком! Нехай за нашим столом завжди панує щирий сміх, пахне домашнім теплом і мандаринами. Бажаю всім міцного здоров'я, достатку, злагоди й найголовнішого: мирного, чистого неба над головою.",
    ),
    (
        "grandparents",
        "Людмила Чиркова",
        0.93,
        "Дорогі наші дідусю й бабусю, від усього серця дякуємо за вашу мудрість, доброту і тепло вашого дому. Нехай дві тисячі двадцять сьомий рік подарує вам міцне здоров'я, тихі мирні ранки, спокій на душі та багато радісних зустрічей із дітьми й онуками.",
    ),
    (
        "kids",
        "Поліна Еккерт(хлопчик)",
        1.03,
        "Ура! З Новим дві тисячі двадцять сьомим роком! Нехай під ялинкою на тебе чекають найкрутіші подарунки, у дворі буде ціла гора пухнастого снігу для санчат і сніжок, а кожен новий день дарує сміх, пригоди й добрих друзів!",
    ),
    (
        "dev",
        "Роман Куліш",
        1.0,
        "Колего, з Новим роком! Бажаю, щоб у дві тисячі двадцять сьомому білди проходили зеленими з першого пушу, прод не падав о третій ночі, міграції йшли без жодного сюрпризу, а зарплата росла швидше за всі дедлайни. І нехай у відпустці ніхто не пише в робочий чат!",
    ),
    (
        "gamer",
        "Артем Окороков",
        1.02,
        "З новим сезоном дві тисячі двадцять сім! Бажаю стабільних двісті сорок еф-пе-ес не лише в іграх, а й у житті, мінімального пінгу в усіх справах, надійної команди без токсиків, щедрого луту та гучної перемоги в кожному важливому матчі!",
    ),
    (
        "couples",
        "Катерина Потапенко",
        0.97,
        "З Новим роком для вас двох! Бережіть одне одного, цінуйте кожен спільний вечір і сміливо мрійте. Нехай у дві тисячі двадцять сьомому буде більше обіймів, красивих подорожей, затишних ранків і щасливих моментів, які хочеться пам'ятати все життя.",
    ),
    (
        "love",
        "Влада Муравець",
        0.96,
        "Нехай дві тисячі двадцять сьомий рік стане роком світлої та справжньої зустрічі. Бажаю зустріти саме ту людину, поруч із якою легко бути собою, сміятися до сліз і будувати спільне майбутнє під мирним небом.",
    ),
    (
        "toast",
        "Юрій Вихованець",
        1.0,
        "Друзі, наповнюйте келихи! Пропоную підняти тост за те, щоб у дві тисячі двадцять сьомому році перемогло світло, у кожній родині було здоров'я і добробут, а гроші приходили легко й на добрі справи. За мир і наше щасливе завтра!",
    ),
    (
        "finale",
        "Інна Гелевера",
        0.99,
        "Дякуємо, що прожили цю новорічну історію разом. Збережіть це тепло в серці, поділіться листівкою з тими, кого любите, і нехай дві тисячі двадцять сьомий рік перевершить усі ваші найсміливіші очікування!",
    ),
]


def main() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    hf_token = load_hf_token_silently()
    print(f"HF_TOKEN loaded from env/.env: {'YES' if hf_token else 'NO'}", flush=True)

    # gradio_client accepts token= (older versions hf_token=)
    try:
        client = Client("patriotyk/styletts2-ukrainian", token=hf_token)
    except TypeError:
        client = Client("patriotyk/styletts2-ukrainian", hf_token=hf_token)

    manifest = []
    for gid, voice, speed, raw_text in LINES:
        print(f"[{gid}] synthesizing with {voice}...", flush=True)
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
            for args in (
                [
                    "ffmpeg", "-y", "-i", str(wav_out),
                    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
                    "-ar", "44100", "-ac", "1", "-b:a", "112k",
                    str(mp3_out),
                ],
                [
                    "ffmpeg", "-y", "-i", str(wav_out),
                    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
                    "-ar", "44100", "-ac", "1", "-c:a", "libvorbis", "-q:a", "4",
                    str(ogg_out),
                ],
            ):
                subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

            probe = subprocess.run(
                [
                    "ffprobe", "-v", "error", "-show_entries", "format=duration",
                    "-of", "default=noprint_wrappers=1:nokey=1", str(mp3_out),
                ],
                capture_output=True, text=True, check=True,
            )
            dur = round(float(probe.stdout.strip()), 2)
            rec = {
                "id": gid,
                "voice": voice,
                "model": "patriotyk/styletts2-ukrainian",
                "duration_s": dur,
                "text": raw_text,
                "mp3": f"assets/audio/voice/voice_{gid}.mp3",
                "ogg": f"assets/audio/voice/voice_{gid}.ogg",
                "mp3_bytes": mp3_out.stat().st_size,
                "ogg_bytes": ogg_out.stat().st_size,
            }
            manifest.append(rec)
            print(f"  OK -> {mp3_out.name} ({dur}s, {rec['mp3_bytes']} bytes)", flush=True)
        except Exception as exc:
            print(f"  ERROR [{gid}]: {exc}", flush=True)

    (OUT_DIR / "manifest.json").write_text(
        json.dumps({"model": "patriotyk/styletts2-ukrainian", "items": manifest}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"DONE: {len(manifest)}/{len(LINES)} voice greetings exported.", flush=True)


if __name__ == "__main__":
    main()
