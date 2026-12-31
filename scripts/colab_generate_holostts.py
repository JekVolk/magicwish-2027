"""Runs HolosTTS (patriotyk/HolosTTS) on Google Colab T4 GPU to generate all
16 crisp Ukrainian studio voice clips:
  - 5 Scene 4 surprise cards (surprise_1..5)
  - 4 Scene 5 interactive tasks (toast, candle_off, candle_on, olivier)
  - 7 minimal contextual scene help hints (help_s1..help_s7)

Exports normalized mono MP3s into /content/out_voices/voice_<id>.mp3 and
archives them to /content/out_voices.zip.
"""
from __future__ import annotations

import os
import re
import subprocess
import zipfile
from pathlib import Path
from unicodedata import normalize

import numpy as np
import soundfile as sf
import torch
from ipa_uk import ipa
from lilstressor_discdepth import DiscDepthStressor
from holos.models import HolosTTS, VoiceEncoder

OUT_DIR = Path("/content/out_voices")
OUT_DIR.mkdir(parents=True, exist_ok=True)
REF_MP3 = Path("/content/voice_intro.mp3")

CLIPS = [
    # 5 Surprises (Scene 4)
    ("surprise_1", 1.0, "Сюрприз! Нехай у дві тисячі двадцять сьомому році буде багато приводів для щирого сміху, легких сюрпризів і теплих обіймів!"),
    ("surprise_2", 1.0, "Вірний настрій і тепло! Бажаємо теплої зустрічі, яку ти запам'ятаєш надовго, і добрих друзів поруч щодня."),
    ("surprise_3", 1.0, "Світлий дім і мандарини! Хай оселя наповнюється світлом, спокоєм, щирим сміхом і ароматом зимових мандаринів."),
    ("surprise_4", 1.0, "Щедрий достаток! Нового року з легкими рішеннями, сміливими мріями та щедрим достатком!"),
    ("surprise_5", 1.0, "Мирне небо над Україною! Добрих новин, світлих ранків і яскравого дві тисячі двадцять сьомого року."),
    # 4 Interactive Tasks (Scene 5)
    ("toast", 1.02, "За мирне небо, міцне здоров'я, щирий сміх і світлий дві тисячі двадцять сьомий рік! Ура!"),
    ("candle_off", 0.96, "Свічки приглушено. Час для затишного тосту."),
    ("candle_on", 1.0, "Свічки знову яскраво сяють!"),
    ("olivier", 1.02, "Олів'є готове! Смачного Нового року!"),
    # 7 Minimal Contextual Scene Help Hints
    ("help_s1", 1.0, "Натисни Відкрити привітання, щоб почати історію. Унизу можеш увімкнути звук або послухати живу озвучку. На телефоні просто гортай вгору, як у ТікТок."),
    ("help_s2", 1.0, "Натисни Перетворити на салют або торкнися неба, щоб запустити світлові іскри й голубів миру."),
    ("help_s3", 1.0, "Торкайся темних віконець унизу, щоб запалити всі шість вогників і освітити святкове місто."),
    ("help_s4", 1.0, "Кидай сніжки в золоті мішені, гладь песика, запускай санчата, прикрашай ялинку й натискай Відкрити сюрприз або подарунки під ялинкою."),
    ("help_s5", 1.0, "Відкрий шампанське й цокнися келихами, приглуши або запали свічки, почисть мандаринки та збери олів'є з усіх семи інгредієнтів."),
    ("help_s6", 1.0, "Запусти ліхтарик мрій і відкрий Капсулу часу дві тисячі двадцять сім, щоб записати своє бажання голосом або текстом прямо у браузері."),
    ("help_s7", 1.0, "Відкрий персональну листівку, послухай живе привітання, збережи картку або поділися нею у Телеграм, Вайбер, Вотсап чи есемес."),
]


def split_parts(text: str) -> list[str]:
    text = re.sub(r"(\w+[^.,!:?\-])\n", r"\1. ", text).replace("\n", " ")
    text = text.replace("«", "").replace("»", "")
    parts = [""]
    for i, ch in enumerate(text):
        parts[-1] += ch
        if ch in ".?!:" and i < len(text) - 1 and text[i + 1] == " ":
            if len(parts[-1]) > 80:
                parts.append("")
    return [p.strip() for p in parts if p.strip()]


def main() -> None:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"HolosTTS device: {device}", flush=True)

    stressor = DiscDepthStressor.from_pretrained(
        "skypro1111/lilstressor-uk-discdepth",
        device="auto",
        mode="adaptive",
        early_exit_entropy=0.05,
    )
    model = HolosTTS("patriotyk/HolosTTS", device=device)

    voice = None
    if REF_MP3.exists():
        try:
            ve = VoiceEncoder("patriotyk/HolosTTS", device=device)
            ref_wav = Path("/tmp/ref_intro.wav")
            subprocess.run(
                ["ffmpeg", "-y", "-i", str(REF_MP3), "-t", "10", "-ar", "24000", "-ac", "1", str(ref_wav)],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            vt = ve.encode(str(ref_wav))
            voice = vt.squeeze(0).cpu()
            print("Voice cloned from voice_intro.mp3!", flush=True)
        except Exception as exc:
            print(f"Voice clone fallback to preset due to: {exc}", flush=True)

    if voice is None:
        keys = list(model.voices.keys())
        voice = "Гаська Шиян" if "Гаська Шиян" in keys else keys[0]
        print(f"Using preset voice: {voice}", flush=True)

    generated = []
    for cid, speed, text in CLIPS:
        print(f"[{cid}] synthesizing...", flush=True)
        chunks = []
        for part in split_parts(text):
            t = normalize("NFKC", part.replace('"', "").replace("+", "\u0301"))
            t = re.sub(r"[᠆‐‑‒–—―⁻₋−⸺⸻]", "-", t)
            if t[-1] not in ".?!:-":
                t += "."
            t = stressor.stress(t)
            ps = ipa(t)
            if ps:
                wav = model.generate(ps, voice, speed=speed).squeeze()
                chunks.append(wav)
        if not chunks:
            print(f"  SKIP empty {cid}", flush=True)
            continue
        data = torch.concatenate(chunks).cpu().numpy()
        peak = float(np.abs(data).max()) or 1.0
        data = (data / peak * 0.92).astype(np.float32)

        raw_wav = Path(f"/tmp/voice_{cid}.wav")
        sf.write(str(raw_wav), data, 24000)

        mp3_out = OUT_DIR / f"voice_{cid}.mp3"
        subprocess.run(
            [
                "ffmpeg", "-y", "-i", str(raw_wav),
                "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
                "-ar", "44100", "-ac", "1", "-b:a", "96k",
                str(mp3_out),
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        print(f"  OK -> {mp3_out.name} ({mp3_out.stat().st_size} bytes)", flush=True)
        generated.append(mp3_out)

    zip_path = Path("/content/out_voices.zip")
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_STORED) as zf:
        for p in generated:
            zf.write(p, arcname=p.name)
    print(f"DONE: {len(generated)}/{len(CLIPS)} clips packed -> {zip_path}", flush=True)


if __name__ == "__main__":
    main()
