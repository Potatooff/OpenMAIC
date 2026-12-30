#!/usr/bin/env bash
# Smoke test for the local Cohere Transcribe server.
# Usage:  ./smoke-test.sh [audio-file]     (defaults to a short FLEURS sample)
# Env:    ASR_BASE_URL (default http://localhost:8000/v1), ASR_MODEL (default cohere),
#         ASR_API_KEY (default: read from data/api-key, the native server's file)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KEY="${ASR_API_KEY:-}"
if [[ -z "$KEY" && -s "$HERE/data/api-key" ]]; then KEY="$(cat "$HERE/data/api-key")"; fi
AUTH=()
if [[ -n "$KEY" && "$KEY" != "off" ]]; then AUTH=(-H "Authorization: Bearer $KEY"); fi

BASE_URL="${ASR_BASE_URL:-http://localhost:8000/v1}"
MODEL="${ASR_MODEL:-cohere}"
AUDIO="${1:-}"

if [[ -z "$AUDIO" ]]; then
  AUDIO="$(mktemp --suffix=.wav)"
  echo "Downloading sample audio..."
  curl -fsSL -o "$AUDIO" \
    "https://huggingface.co/datasets/hf-internal-testing/dummy-audio-samples/resolve/main/fleurs_en_us_test_0346.wav"
fi

ROOT="${BASE_URL%/v1}"
echo "== Health =="
curl -fsS "$ROOT/health" || { echo "server not reachable at $BASE_URL"; exit 1; }
echo

echo "== Models =="
curl -fsS "${AUTH[@]}" "$BASE_URL/models" | head -c 400; echo

echo "== Transcribe (JSON) =="
curl -fsS "${AUTH[@]}" "$BASE_URL/audio/transcriptions" -F "model=$MODEL" -F "language=en" -F "file=@$AUDIO"; echo

echo "== Transcribe (word timestamps) =="
curl -fsS "${AUTH[@]}" "$BASE_URL/audio/transcriptions" -F "model=$MODEL" -F "language=en" \
  -F "response_format=verbose_json" -F "timestamp_granularities[]=word" -F "file=@$AUDIO" | head -c 600; echo

echo "(word timestamps come from the NVIDIA/vLLM variant only)"
echo "OK"
