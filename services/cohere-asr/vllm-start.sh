#!/bin/sh
# Starts vLLM with an API key (NVIDIA profile). The key is ASR_API_KEY when
# set; otherwise it is read from /keys/api-key, or made and saved there on
# first start. Print it with:  docker compose exec cohere-asr cat /keys/api-key
set -eu

KEY_FILE=/keys/api-key
if [ -n "${ASR_API_KEY:-}" ]; then
  KEY="$ASR_API_KEY"
elif [ -s "$KEY_FILE" ]; then
  KEY="$(cat "$KEY_FILE")"
else
  mkdir -p /keys
  umask 077
  KEY="asr-$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
  printf '%s\n' "$KEY" > "$KEY_FILE"
fi
echo "API key: $KEY (in $KEY_FILE unless ASR_API_KEY is set)"

# ENFORCE_EAGER=0 turns CUDA-graph capture back on (faster, more VRAM).
EAGER="--enforce-eager"
[ "${ENFORCE_EAGER:-1}" = "0" ] && EAGER=""

# shellcheck disable=SC2086
exec vllm serve "${MODEL_ID:-CohereLabs/cohere-transcribe-2.0-nano-vllm}" \
  --served-model-name "${SERVED_MODEL_NAME:-cohere}" \
  --api-key "$KEY" \
  --trust-remote-code \
  --gpu-memory-utilization "${GPU_MEMORY_UTILIZATION:-0.05}" \
  --max-num-seqs "${MAX_NUM_SEQS:-2}" \
  --max-num-batched-tokens "${MAX_NUM_BATCHED_TOKENS:-2048}" \
  --max-model-len "${MAX_MODEL_LEN:-4096}" \
  $EAGER
