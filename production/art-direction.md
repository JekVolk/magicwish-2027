# MagicWish 2027 - Art Direction & Visual Bible

## Core Creative Concept

**MagicWish 2027: Від темряви до світла** moves from a crisp winter midnight street into an abundant, luminous celebration of peace, warmth, and renewal across Ukraine. Every frame should feel bright, welcoming, and celebratory: glowing windows, golden garlands, crisp winter air, cozy indoor hearth light, and concentrated bursts of fireworks in a deep midnight-indigo sky.

## Style Anchor (Verbatim Prompt Sentence)

Reuse this exact single sentence inside every image generation prompt across all scenes and foreground cutouts to lock lighting, palette, and photographic unity:

> Luminous cinematic winter photography in a deep midnight indigo sky illuminated by abundant warm golden garlands, glowing Ukrainian apartment windows, a sparkling festive Christmas tree, and concentrated dazzling golden fireworks over soft blue-shadowed snow, radiating joy, warmth, peace, hope, and celebratory 2027 light.

## Multi-Plane Depth & Motion Grammar (`nano-banana-parallax`)

### 3-Plane Stage Architecture
- Target **3 real visual depth planes** (`z-scene`, `z-mid`, `z-near`) on the opening cover and story chapters:
  - `z-scene` (opaque base plate): Full-bleed 16:9 environment holding the primary landmark, wide sky/open copy pocket, and calm outer margins for foreground depth.
  - `z-mid` (native RGBA cutout): Grounded midground anchor bled cleanly off the bottom or side edge (e.g., snow-dusted lantern post, gift pile, wooden sled, festive table foreground, glowing pine rail). Drifts noticeably faster than `z-scene`.
  - `z-near` (native RGBA cutout): Close edge framing or window aperture shell `0.5-2m` from the lens along 1-2 outer borders, drifting `2x-3x` faster than `z-scene` with opposing fine-pointer parallax and subtle shallow-DOF bokeh.
- Render all layers inside a single `position: fixed; inset: 0;` stage with one shared 16:9 cover-sized overscan container (`6-10%` overscan headroom) to avoid sticky-container clipping and empty edges during parallax.
- Keep `<= 6` active high-res textures decoded at once; cull layers (`visibility: hidden`, clear `will-change`, reset `filter: none`) only once `100%` occluded or outside the viewport.

### Monumental Opening Cover (`p = 0`)
- Hide all top navigation chrome at `p = 0` (`opacity: 0; visibility: hidden; pointer-events: none; inert`).
- Once scrolling starts, reveal only a transparent bar-free corner header: wordmark top-left (returns to top) and 1-2 clean action buttons top-right (settings/builder/sound dialogs). No floating pill navbars or middle chapter-jump links.
- Stage the giant **Z-sandwiched cover title (`2027`)** inside the shared 16:9 stack: placed *in front of* `z-scene` (glowing night street and concentrated fireworks) and *behind* a `z-mid`/`z-near` foreground silhouette (pine boughs, festooned arch, or snowy roof edge) partially overlapping the bottom/outer edges of the monumental numerals while keeping all 4 digits effortlessly readable.

### Transitions & Optical Focus
- Carry camera momentum in **one continuous physical direction** between adjacent scenes (no same-edge yo-yo wipes and no double-exposure sharp-room crossfades).
- Behind solid foreground wipes or parting frosted shutters, hold both scenes at `opacity: 1` and mask the incoming scene with `clip-path` inside the opaque seam.
- Use selective optical focus on 1-3 beats: soft rack-focus on the cosmic window frame or candlelit bokeh behind reading beats, resetting `filter: none` once blur drops near zero.
- Honor `prefers-reduced-motion: reduce` and disable fine-pointer parallax on `pointer: coarse`.

### Asymmetric Edge Clamp & Last-Line Clearance
- Clamp edge-anchored RGBA cutouts strictly on inward travel so cut borders stay offscreen; allow free outward tucking past the anchored edge.
- Reserve calm low-detail copy pockets tall enough to keep the headline and the last line of body/CTA text unobstructed on both `1440x900` (16:10) and `1366x768` (16:9).

## Physical Winter Lighting & Materials (`winter-game-realism`)

Apply concrete rendering physics in every art prompt and WebGL/canvas particle overlay (never vague "make it realistic" wording):

1. **Snow Albedo Cap (No White Paper Look):** Cap base snow albedo around `0.78-0.88` with a cool indigo-slate tint in shadow (`#9fb4d4` to `#d7e3f4`). Never use pure `#FFFFFF` or pure `#000000` anywhere in UI tokens or lighting highlights.
2. **Roughness Separation:** Contrast matte fresh powder snow (`0.75-0.95` roughness) and frosted wool/wood against glossy packed walkway ice, champagne glass, baubles, and wet window frost (`0.05-0.20` roughness).
3. **Procedural Micro-Detail & Normal Depth:** Describe multi-octave wind-sculpted drifts (FBM micro-bumps), crisp footprint impressions, sled runner grooves, and knitted textile weave catching warm grazing light.
4. **Contact Ambient Occlusion (AO):** Ground every Christmas tree base, wooden sled, wrapped gift box, festive plate, candle holder, and dog paw with crisp soft contact AO shadows so nothing floats.
5. **Nocturnal Dusk/Midnight HDRI Mood:** Anchor ambient fill in a deep midnight-indigo winter sky dome, letting warm domestic windows (`2700K-3000K`) and golden garlands (`2400K-2800K`) carve strong warm-vs-cool separation.
6. **Soft Diffused Shadows:** Cast soft penumbra shadows from pine branches, railings, and holiday tableware across snow and linen.
7. **Planar Reflections (Ice & Glass):** Reflect golden garland bokeh and concentrated firework arcs softly across frozen courtyard ice patches, windowpanes, and champagne flutes.
8. **Subsurface Scattering (SSS) Rim Glow:** Give translucent snowbank crests, frosted pine needles, tangerine skin, and glass ornaments soft warm amber-gold backlit rim scatter from nearby lamps and fireworks.
9. **Particles & Atmosphere:** Layer sparse gentle ambient snow flurries, golden firework ember sparks, and soft drifting stardust via lightweight canvas/WebGL particles tuned for Intel UHD integrated graphics.
10. **Volumetric Light Beams:** Soften streetlamp halos, warm window light shafts, and rising celebratory light beams gently into the cold winter air without harsh white clipping.
11. **Selective Motion Depth:** Subtle edge-weighted bokeh and velocity-softened snow streaks during forward scroll transitions; static crisp clarity at rest beats.
12. **ACES Filmic Color Grading:** Balance deep cool midnight-indigo shadows (`#0b1224`) cleanly against radiant warm amber-gold highlights (`#f5b841`) with rolled-off bright peaks so fireworks sparkle without washing out.

## Typography, Tokens & UI Discipline (`gemini-frontend-design`)

### Fonts (Strict Max 2 Cyrillic-Capable Google Fonts)
- **Display Font:** `Unbounded` (bold geometric display with full Cyrillic support and festive modern impact). Documented alternatives if a gentler editorial voice is requested: `Montserrat Alternates` or `Playfair Display`.
- **Body & UI Font:** `Manrope` (crisp humanist sans with full Cyrillic support and `font-variant-numeric: tabular-nums` for dates, countdowns, and scores; no 3rd monospace font).
- **Scale Discipline:**
  - Hero / Z-sandwiched cover title (`2027`) and brand wordmark are exempt from the body limit: `clamp(4.2rem, min(16vw, 24dvh), 15rem)`, tight tracking `-0.04em`, line-height `0.9`.
  - Exactly **3 font sizes below the hero**:
    - `--text-heading`: `clamp(1.75rem, min(3.4vw, 5.2dvh), 2.75rem)` (scene headlines)
    - `--text-body`: `clamp(1.0rem, 1.15vw, 1.125rem)` (1-2 warm sentences, `max-width: 60ch`, `1.55` line-height)
    - `--text-sm`: `0.875rem` (14px floor for UI buttons, form labels, and captions; never `< 13px` above the fold)
  - Differentiate sub-labels, buttons, and cards with weight, color, and spacing rather than inventing extra sizes.
- **Grandparents Accessibility Mode (`large_font: true`):** Scales `--text-body` to `1.25rem` and `--text-sm` to `1rem`, increases line spacing, and keeps `Next Scene` button prominently reachable.

### Color Tokens (Default Theme: `midnight-gold`)

| Token | Hex | Role |
|---|---|---|
| `--bg-canvas` | `#0b1224` | Midnight indigo primary background |
| `--bg-surface` | `#131e38` | Translucent modal/card surface tint |
| `--text-primary` | `#d7e3f4` | Soft snow-ice primary text (14.4:1 on `#0b1224`) |
| `--text-muted` | `#9cb1d1` | Secondary ice text (8.5:1 on `#0b1224`) |
| `--accent-gold` | `#f5b841` | Warm amber-gold primary CTA & highlight (10.5:1 on `#0b1224`) |
| `--accent-gold-ink` | `#0b1224` | Text on gold CTA buttons (10.5:1) |
| `--accent-pine` | `#1a4331` | Pine-emerald secondary surface accent |
| `--accent-crimson` | `#c94038` | Hearth-crimson celebration accent |

### Theme Variants (`?theme=`)

1. **`midnight-gold` (default):** Deep midnight-indigo sky (`#0b1224`), surface `#131e38`, soft snow-ice text `#d7e3f4`, muted `#9cb1d1`, amber-gold primary accent `#f5b841`, pine `#1a4331`, hearth crimson `#c94038`. Classic Kyiv/Ukrainian luminous winter celebration.
2. **`emerald-frost`:** Deep Carpathian pine night (`#0a1d19`), surface `#122d26`, frost text `#dcecf0`, muted `#9cc0ba`, mint-frost accent `#7fd8be`, warm golden highlight `#f0c45e`, deep evergreen shadow `#14352a`. Crisp alpine spruce mood with warm lantern glow.
3. **`crimson-hearth`:** Warm velvet winter night (`#1c0d12`), surface `#2b161d`, cream-snow text `#f0e2da`, muted `#c9aba3`, glowing hearth gold `#f2b14a`, festive crimson accent `#c94038`, dark berry shadow `#381822`. Cozy candlelit home and embroidered holiday warmth.

### Contrast, Copy & Chrome Guardrails
- Minimum contrast: `>= 4.5:1` for all body/UI text and `>= 3.0:1` for large display headlines, verified via automated Playwright pixel-contrast QA on `1440x900` and `1366x768`.
- Default to `text-shadow: none` over calm sky/shadow pockets; use soft feathered radial-gradient scrims only if pixel QA flags marginal background variance.
- Sentence case UI labels. Zero eyebrows or kickers above headings. Zero decorative badges/chips/pills. Zero `01`/`02` prefixes or Roman numerals inside user-facing titles. Zero scroll cues. Zero pure `#000000`/`#FFFFFF`. Zero nested bordered card cages. One primary CTA per content beat.
- Direct, lively, joyful Ukrainian copy with regular hyphens `-`, periods, commas, or colons only (zero em-dashes and zero en-dashes).
