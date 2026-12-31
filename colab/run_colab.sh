#!/usr/bin/env bash
# MagicWish 2027 — Google Colab CLI Runner (for WSL Ubuntu-22.04)
#
# Usage:
#   ./colab/run_colab.sh --step all
#   ./colab/run_colab.sh --step music --model ace-step
#   ./colab/run_colab.sh --step sfx --sfx-model audioldm2
#   ./colab/run_colab.sh --step cutout --photos-dir ./input/photos
#   ./colab/run_colab.sh --step all --dry-run
#   ./colab/run_colab.sh --step music --keep   # do not auto-stop Colab VM on exit
#
# Prerequisites in WSL Ubuntu-22.04:
#   pip install google-colab-cli
#   colab auth login

set -euo pipefail

STEP="all"
MUSIC_MODEL="ace-step"
SFX_MODEL="audioldm2"
CUTOUT_MODEL="birefnet-general"
PHOTOS_DIR="./input/photos"
OUT_DIR="./assets/colab_output"
SESSION_NAME="magicwish-2027"
KEEP_ALIVE=0
DRY_RUN=0

usage() {
  cat <<EOF
MagicWish 2027 Colab Pipeline Runner

Options:
  --step <music|sfx|cutout|all>   Pipeline step to execute (default: all)
  --model <ace-step|ace-flash|musicgen-small>
                                  Music model (default: ace-step)
  --sfx-model <audioldm2|stable-audio>
                                  SFX model (default: audioldm2)
  --cutout-model <name>           rembg model (default: birefnet-general)
  --photos-dir <path>             Local directory of photos for cutout step
  --out-dir <path>                Local download destination (default: ./assets/colab_output)
  --session <name>                Colab session label (default: magicwish-2027)
  --keep                          Keep Colab T4 session running after exit
  --dry-run                       Print commands without executing them
  -h, --help                      Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --step) STEP="$2"; shift 2 ;;
    --model) MUSIC_MODEL="$2"; shift 2 ;;
    --sfx-model) SFX_MODEL="$2"; shift 2 ;;
    --cutout-model) CUTOUT_MODEL="$2"; shift 2 ;;
    --photos-dir) PHOTOS_DIR="$2"; shift 2 ;;
    --out-dir) OUT_DIR="$2"; shift 2 ;;
    --session) SESSION_NAME="$2"; shift 2 ;;
    --keep) KEEP_ALIVE=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 1 ;;
  esac
done

case "$STEP" in
  music|sfx|cutout|all) ;;
  *) echo "Invalid --step '$STEP'. Expected: music|sfx|cutout|all" >&2; exit 1 ;;
esac

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
mkdir -p "$OUT_DIR"

COLAB_STARTED=0

run() {
  echo "[run] $*"
  if [[ "$DRY_RUN" -eq 0 ]]; then
    "$@"
  fi
}

cleanup() {
  local exit_code=$?
  if [[ "$COLAB_STARTED" -eq 1 && "$KEEP_ALIVE" -eq 0 ]]; then
    echo "[cleanup] Stopping Colab session '$SESSION_NAME'..."
    if [[ "$DRY_RUN" -eq 0 ]]; then
      colab stop || true
    else
      echo "[run] colab stop"
    fi
  elif [[ "$COLAB_STARTED" -eq 1 && "$KEEP_ALIVE" -eq 1 ]]; then
    echo "[cleanup] --keep set; leaving Colab session '$SESSION_NAME' running."
  fi
  exit "$exit_code"
}
trap cleanup EXIT INT TERM

if [[ "$DRY_RUN" -eq 0 ]] && ! command -v colab >/dev/null 2>&1; then
  echo "ERROR: 'colab' CLI not found in PATH. Install with: pip install google-colab-cli" >&2
  exit 1
fi

echo "=== MagicWish 2027 Colab Runner ==="
echo "Project : $PROJECT_ROOT"
echo "Step    : $STEP"
echo "Music   : $MUSIC_MODEL"
echo "SFX     : $SFX_MODEL"
echo "Cutout  : $CUTOUT_MODEL"
echo "Out dir : $OUT_DIR"

# 1. Start GPU session
run colab new --gpu T4 --name "$SESSION_NAME"
COLAB_STARTED=1

# 2. Install base dependencies remotely
run colab exec "pip install -q torch torchaudio transformers diffusers accelerate soundfile scipy numpy pillow rembg onnxruntime-gpu"

# 3. Execute requested steps
if [[ "$STEP" == "music" || "$STEP" == "all" ]]; then
  echo "--- Step: Music ($MUSIC_MODEL) ---"
  run colab exec -f "$SCRIPT_DIR/generate_music.py" -- --model "$MUSIC_MODEL" --variants 2 --output-dir /content/output/music
  run colab download /content/output/music "$OUT_DIR/music"
fi

if [[ "$STEP" == "sfx" || "$STEP" == "all" ]]; then
  echo "--- Step: SFX ($SFX_MODEL) ---"
  run colab exec -f "$SCRIPT_DIR/generate_sfx.py" -- --model "$SFX_MODEL" --output-dir /content/output/sfx
  run colab download /content/output/sfx "$OUT_DIR/sfx"
fi

if [[ "$STEP" == "cutout" || "$STEP" == "all" ]]; then
  echo "--- Step: Cutout ($CUTOUT_MODEL) ---"
  if [[ -d "$PHOTOS_DIR" ]]; then
    run colab upload "$PHOTOS_DIR" /content/input/photos
  else
    echo "[warn] Photos directory '$PHOTOS_DIR' does not exist; skipping upload (expecting remote photos)."
  fi
  run colab exec -f "$SCRIPT_DIR/cutout_birefnet.py" -- --model "$CUTOUT_MODEL" --input-dir /content/input/photos --output-dir /content/output/cutouts
  run colab download /content/output/cutouts "$OUT_DIR/cutouts"
fi

# 4. Inspect logs
run colab log --tail 80

echo "=== Finished! Downloaded outputs are in: $OUT_DIR ==="
echo "Next local step: python scripts/process_audio.py --music-dir $OUT_DIR/music --sfx-dir $OUT_DIR/sfx"
