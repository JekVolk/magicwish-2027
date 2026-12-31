#!/usr/bin/env bash
# Safely passes HF_TOKEN from C:\project\new-year\.env into a Colab GPU run
# WITHOUT ever printing or echoing the token, and ALWAYS terminates the VM on exit.
set -euo pipefail

export HOME=/root
export PATH="/root/.local/bin:/usr/local/bin:$PATH"

ENV_FILE="/mnt/c/project/new-year/.env"
HF_VAL=""
if [[ -f "$ENV_FILE" ]]; then
  HF_VAL="$(grep -E '^HF_TOKEN=' "$ENV_FILE" | head -n1 | cut -d'=' -f2- | tr -d '\r"' | tr -d "'")"
fi

if [[ -z "$HF_VAL" ]]; then
  echo "ERROR: HF_TOKEN not found in $ENV_FILE" >&2
  exit 1
fi

SESSION="mw-music-hf"
cleanup() {
  colab stop -s "$SESSION" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "Starting Colab T4 music run (HF_TOKEN loaded silently)..."
mkdir -p /mnt/c/project/new-year/assets/candidates/music_colab
colab run --gpu T4 --keep --timeout 0 -s "$SESSION" \
  --env "HF_TOKEN=$HF_VAL" \
  /mnt/c/project/new-year/colab/generate_music.py \
  --model ace-step --variants 1 --out-dir /content/output/music

colab download -s "$SESSION" /content/output/music /mnt/c/project/new-year/assets/candidates/music_colab/ || true
colab log -s "$SESSION" --output /mnt/c/project/new-year/colab/music_run_log.ipynb || true
echo "DONE: Colab session cleaned up via trap."
