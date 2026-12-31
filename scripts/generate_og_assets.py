"""Generates Telegram / Open Graph 1200x630 preview card + PWA icons for MagicWish 2027."""
from __future__ import annotations

import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parents[1]
ORIG = ROOT / "assets" / "originals"
LAYERS = ROOT / "website" / "assets" / "layers"
OUT_OG = ROOT / "website" / "assets" / "og-preview.jpg"
ICON_DIR = ROOT / "website" / "assets" / "icons"


def load_font(candidates: list[str], size: int) -> ImageFont.FreeTypeFont:
    for path in candidates:
        p = Path(path)
        if p.exists():
            return ImageFont.truetype(str(p), size=size)
    return ImageFont.load_default()


def generate_og_card() -> None:
    W, H = 1200, 630
    base = Image.open(ORIG / "s1_scene_raw.jpg").convert("RGBA")

    # Center-crop slightly higher to show fireworks & domes beautifully in 1.91:1
    bw, bh = base.size
    target_ratio = W / H
    src_ratio = bw / bh
    if src_ratio > target_ratio:
        new_w = int(bh * target_ratio)
        x0 = (bw - new_w) // 2
        crop = base.crop((x0, 0, x0 + new_w, bh))
    else:
        new_h = int(bw / target_ratio)
        y0 = int((bh - new_h) * 0.32)
        crop = base.crop((0, y0, bw, min(bh, y0 + new_h)))
    canvas = crop.resize((W, H), Image.Resampling.LANCZOS)

    # Soft dark-indigo left-center gradient scrim for crisp mobile Telegram readability
    scrim = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(scrim)
    for x in range(W):
        t = max(0.0, 1.0 - x / (W * 0.78))
        alpha = int((t ** 1.45) * 185)
        sd.line([(x, 0), (x, H)], fill=(11, 18, 36, alpha))
    # Subtle top & bottom framing vignette
    for y in range(H):
        tb = max(0.0, (y - H * 0.76) / (H * 0.24))
        if tb > 0:
            sd.line([(0, y), (W, y)], fill=(8, 13, 26, int((tb ** 1.6) * 120)))
    canvas = Image.alpha_composite(canvas, scrim)

    # Composite snow-dusted pine boughs with warm golden bulbs on corners
    pine = Image.open(LAYERS / "prop-pine-frame.webp").convert("RGBA")
    pine = pine.resize((W, int(pine.height * (W / pine.width))), Image.Resampling.LANCZOS)
    canvas.alpha_composite(pine, (0, H - pine.height + 16))

    # Subtle golden ambient sparkles
    rng = random.Random(2027)
    sparks = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sp = ImageDraw.Draw(sparks)
    for _ in range(38):
        sx = rng.randint(40, W - 40)
        sy = rng.randint(30, H - 140)
        r = rng.randint(1, 3)
        a = rng.randint(90, 210)
        sp.ellipse((sx - r, sy - r, sx + r, sy + r), fill=(248, 212, 130, a))
    sparks = sparks.filter(ImageFilter.GaussianBlur(0.8))
    canvas = Image.alpha_composite(canvas, sparks)

    # Typography
    draw = ImageDraw.Draw(canvas)
    font_bold = [
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\calibrib.ttf",
    ]
    font_reg = [
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\calibri.ttf",
    ]
    f_hero = load_font(font_bold, 178)
    f_title = load_font(font_bold, 48)
    f_sub = load_font(font_reg, 27)
    f_tag = load_font(font_bold, 22)

    # Subtle golden border frame inside safe zone
    draw.rounded_rectangle((22, 22, W - 22, H - 22), radius=18, outline=(245, 184, 65, 95), width=2)

    x_left = 76
    # Shadow + Monumental 2027 positioned cleanly inside deep indigo sky pocket
    draw.text((x_left + 4, 48), "2027", font=f_hero, fill=(8, 13, 26, 155))
    draw.text((x_left, 42), "2027", font=f_hero, fill=(244, 211, 136, 255))

    # Main Title
    draw.text((x_left + 2, 240), "Від темряви до світла", font=f_title, fill=(8, 13, 26, 155))
    draw.text((x_left, 237), "Від темряви до світла", font=f_title, fill=(226, 236, 248, 255))

    # Warm description
    draw.text(
        (x_left + 1, 305),
        "Персональна новорічна історія з феєрверками,",
        font=f_sub,
        fill=(8, 13, 26, 140),
    )
    draw.text(
        (x_left, 303),
        "Персональна новорічна історія з феєрверками,",
        font=f_sub,
        fill=(218, 230, 248, 255),
    )
    draw.text(
        (x_left + 1, 341),
        "святковим столом, інтерактивом та побажаннями.",
        font=f_sub,
        fill=(8, 13, 26, 140),
    )
    draw.text(
        (x_left, 339),
        "святковим столом, інтерактивом та побажаннями.",
        font=f_sub,
        fill=(218, 230, 248, 255),
    )

    # Clean brand accent pill
    pill_box = (x_left, 398, x_left + 356, 448)
    draw.rounded_rectangle(pill_box, radius=25, fill=(245, 184, 65, 248))
    draw.text((x_left + 28, 409), "MagicWish 2027  •  Відкрити", font=f_tag, fill=(11, 18, 36, 255))

    OUT_OG.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(OUT_OG, "JPEG", quality=90, optimize=True, progressive=True)
    print(f"OG preview saved: {OUT_OG} ({OUT_OG.stat().st_size} bytes)")


def generate_icons() -> None:
    ICON_DIR.mkdir(parents=True, exist_ok=True)

    # Crisp SVG favicon (midnight indigo + golden 8-point Christmas star)
    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="16" fill="#0b1224"/>
  <path d="M32 10 L37.2 26.8 L54 32 L37.2 37.2 L32 54 L26.8 37.2 L10 32 L26.8 26.8 Z" fill="#f5b841"/>
  <circle cx="32" cy="32" r="4.5" fill="#fff0be"/>
</svg>
"""
    (ICON_DIR / "favicon.svg").write_text(svg, encoding="utf-8")

    # Raster icons for Apple Touch & PWA manifest
    for size, name in [(180, "apple-touch-icon.png"), (192, "icon-192.png"), (512, "icon-512.png")]:
        im = Image.new("RGBA", (size, size), (11, 18, 36, 255))
        d = ImageDraw.Draw(im)
        cx, cy = size / 2, size / 2
        # Soft amber glow halo
        halo = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        hd = ImageDraw.Draw(halo)
        r_h = size * 0.36
        hd.ellipse((cx - r_h, cy - r_h, cx + r_h, cy + r_h), fill=(245, 184, 65, 90))
        halo = halo.filter(ImageFilter.GaussianBlur(size * 0.08))
        im = Image.alpha_composite(im, halo)
        d = ImageDraw.Draw(im)

        r_out = size * 0.34
        r_in = size * 0.095
        pts = [
            (cx, cy - r_out),
            (cx + r_in, cy - r_in),
            (cx + r_out, cy),
            (cx + r_in, cy + r_in),
            (cx, cy + r_out),
            (cx - r_in, cy + r_in),
            (cx - r_out, cy),
            (cx - r_in, cy - r_in),
        ]
        d.polygon(pts, fill=(245, 184, 65, 255))
        r_c = size * 0.068
        d.ellipse((cx - r_c, cy - r_c, cx + r_c, cy + r_c), fill=(255, 240, 190, 255))
        out = ICON_DIR / name
        im.save(out, "PNG", optimize=True)
        print(f"Icon saved: {out.name} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    generate_og_card()
    generate_icons()
