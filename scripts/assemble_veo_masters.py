"""Assembles all 7 real Veo 24fps clips into cinema-grade 16:9 1080p & 9:16 Stories
masters (unified color grade, silky xfade transitions, real Veo ambient sound +
real StyleTTS2-Ukrainian studio voices — ZERO harsh procedural synth music!),
plus lightweight looping GIFs for previews and muted MP4 hero loops for the website.
"""
from __future__ import annotations

import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
RAW_VID = ROOT / "assets" / "video_raw"
OUT_REP = ROOT / "reports"
GIF_DIR = OUT_REP / "gifs"
WEB_VID = ROOT / "website" / "assets" / "video"
VOICE_DIR = ROOT / "website" / "assets" / "audio" / "voice"

# Order & dynamic durations (total ~48s before xfade overlap -> ~43.5s brisk cinema flow)
CLIPS = [
    ("clip_01.mp4", 0.5, 7.2),  # Lviv festive street & sparklers
    ("clip_02.mp4", 0.5, 6.8),  # White doves of peace over golden domes
    ("clip_03.mp4", 0.4, 6.6),  # Kyiv bridge over Dnipro & fireworks
    ("clip_04.mp4", 0.5, 7.4),  # Family, puppy, sled & Christmas tree
    ("clip_05.mp4", 0.4, 7.2),  # Olivier salad, champagne, tangerines, vyshyvanka
    ("clip_06.mp4", 0.5, 6.5),  # Carpathians, aurora & wish lanterns
    ("clip_07.mp4", 0.4, 8.2),  # Lviv plaza grand finale
]

XFADE_DUR = 0.65
GRADE = "eq=contrast=1.06:saturation=1.14:brightness=0.01,unsharp=5:5:0.45:5:5:0.0"


def run(cmd: list[str], label: str) -> None:
    print(f"--> {label}", flush=True)
    subprocess.run(cmd, check=True)


def build_master(aspect: str, out_path: Path) -> None:
    inputs: list[str] = []
    v_filters: list[str] = []
    a_filters: list[str] = []
    offsets: list[float] = []

    if aspect == "16:9":
        scale_crop = "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080"
    else:
        scale_crop = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920"

    t_acc = 0.0
    for idx, (fname, start, dur) in enumerate(CLIPS):
        inputs += ["-ss", str(start), "-t", str(dur), "-i", str(RAW_VID / fname)]
        v_filters.append(f"[{idx}:v]{scale_crop},{GRADE},fps=24,format=yuv420p,setsar=1[v{idx}]")
        # Gentle real Veo ambient sound (snow, fireworks, cheer) at tasteful bed level
        a_filters.append(f"[{idx}:a]aresample=48000,volume=0.28[a{idx}]")
        if idx == 0:
            t_acc = dur
        else:
            offsets.append(round(t_acc - XFADE_DUR, 3))
            t_acc = t_acc + dur - XFADE_DUR

    total_dur = round(t_acc, 2)

    # Chain video xfades
    prev_v = "v0"
    for i in range(1, len(CLIPS)):
        out_v = f"vx{i}" if i < len(CLIPS) - 1 else "vfinal"
        trans = ["fade", "smoothleft", "fade", "smoothright", "fade", "fade"][(i - 1) % 6]
        v_filters.append(
            f"[{prev_v}][v{i}]xfade=transition={trans}:duration={XFADE_DUR}:offset={offsets[i - 1]}[{out_v}]"
        )
        prev_v = out_v

    # Soft fade-in/out on final video
    v_filters.append(f"[vfinal]fade=t=in:st=0:d=0.6,fade=t=out:st={total_dur - 1.1:.2f}:d=1.1,format=yuv420p[vout]")

    # Chain audio crossfades
    prev_a = "a0"
    for i in range(1, len(CLIPS)):
        out_a = f"ax{i}" if i < len(CLIPS) - 1 else "aamb"
        a_filters.append(f"[{prev_a}][a{i}]acrossfade=d={XFADE_DUR}[{out_a}]")
        prev_a = out_a

    # Add real studio Ukrainian voices (StyleTTS2-Ukrainian) softly over Veo ambience!
    v1_idx = len(CLIPS)
    v2_idx = len(CLIPS) + 1
    inputs += ["-i", str(VOICE_DIR / "voice_intro.mp3")]
    inputs += ["-i", str(VOICE_DIR / "voice_family.mp3")]
    a_filters.append(f"[{v1_idx}:a]aresample=48000,adelay=800|800,volume=1.08[vo1]")
    a_filters.append(f"[{v2_idx}:a]aresample=48000,adelay=22500|22500,volume=1.08[vo2]")
    a_filters.append(
        f"[aamb][vo1][vo2]amix=inputs=3:duration=first:dropout_transition=2,"
        f"afade=t=out:st={total_dur - 1.6:.2f}:d=1.5,loudnorm=I=-15:TP=-1.5:LRA=11[aout]"
    )

    fc = ";".join(v_filters + a_filters)
    cmd = [
        "ffmpeg", "-y", *inputs,
        "-filter_complex", fc,
        "-map", "[vout]", "-map", "[aout]",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-profile:v", "high", "-preset", "medium", "-crf", "19", "-movflags", "+faststart",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-t", str(total_dur),
        str(out_path),
    ]
    run(cmd, f"Building {out_path.name} ({aspect}, {total_dur}s)")


def build_gifs_and_web_loops() -> None:
    GIF_DIR.mkdir(parents=True, exist_ok=True)
    WEB_VID.mkdir(parents=True, exist_ok=True)

    # Lightweight GIF previews (4s, 480px, 12fps) for sharing in Telegram/README
    for idx in (1, 2, 3, 4, 5, 6, 7):
        src = RAW_VID / f"clip_0{idx}.mp4"
        gif_out = GIF_DIR / f"magicwish_clip_0{idx}.gif"
        fc = "fps=12,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer"
        run(
            ["ffmpeg", "-y", "-ss", "1.5", "-t", "4.0", "-i", str(src), "-vf", fc, "-loop", "0", str(gif_out)],
            f"GIF {gif_out.name}",
        )

    # Ultra-clean silent looping MP4 hero backgrounds for website (10s, 720p, ~1.2 MB each)
    for idx in (1, 7):
        src = RAW_VID / f"clip_0{idx}.mp4"
        web_out = WEB_VID / f"scene_0{idx}_loop.mp4"
        run(
            [
                "ffmpeg", "-y", "-ss", "0.2", "-t", "9.0", "-i", str(src),
                "-an", "-vf", "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,format=yuv420p",
                "-c:v", "libx264", "-preset", "slow", "-crf", "26", "-movflags", "+faststart",
                str(web_out),
            ],
            f"Web loop {web_out.name}",
        )


def main() -> None:
    OUT_REP.mkdir(parents=True, exist_ok=True)
    build_master("16:9", OUT_REP / "MagicWish_2027_Veo_16x9_1080p.mp4")
    build_master("9:16", OUT_REP / "MagicWish_2027_Veo_9x16_Stories.mp4")
    build_gifs_and_web_loops()
    print("ALL VEO MASTERS, GIFS & WEB LOOPS READY!")


if __name__ == "__main__":
    main()
