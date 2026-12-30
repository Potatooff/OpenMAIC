#!/usr/bin/env bash
# Sets up the native (no Docker) Cohere Transcribe server on Linux.
# Requires Python 3.11+. Creates ./venv next to this script, installs torch
# for your GPU + transformers, then starts the server.
#   ./setup-native.sh          # NVIDIA GPU (CUDA 12.8)
#   ./setup-native.sh intel    # Intel Arc GPU (XPU); needs Intel's compute
#                              # runtime (see README, "Intel Arc")
#   ./setup-native.sh cpu      # no GPU
# The API key is printed at start and kept in data/api-key.
set -euo pipefail

GPU="${1:-nvidia}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV="$HERE/venv"
PY="$VENV/bin/python"

if [[ ! -x "$PY" ]]; then
  python3 -m venv "$VENV"
  "$PY" -m pip install -U pip
fi

case "$GPU" in
  nvidia) "$PY" -m pip install torch --index-url https://download.pytorch.org/whl/cu128; export DEVICE=cuda ;;
  intel)  "$PY" -m pip install torch --index-url https://download.pytorch.org/whl/xpu;   export DEVICE=xpu ;;
  cpu)    "$PY" -m pip install torch --index-url https://download.pytorch.org/whl/cpu;   export DEVICE=cpu ;;
  *) echo "usage: $0 [nvidia|intel|cpu]" >&2; exit 2 ;;
esac
"$PY" -m pip install "transformers[audio]>=5.27.0"

echo "Starting server on http://localhost:8000 (Ctrl+C to stop)..."
exec "$PY" "$HERE/native-server.py"
