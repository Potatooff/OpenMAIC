# Sets up the native (no Docker) Cohere Transcribe server on Windows.
# Requires Python 3.11+ on PATH. Creates services\cohere-asr\venv next to
# this script, installs CUDA torch + transformers, then starts the server.
# Run from PowerShell:  .\setup-native.ps1
# Stop with Ctrl+C. To run again later:  .\venv\Scripts\python.exe native-server.py

$ErrorActionPreference = "Stop"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Venv = Join-Path $Here "venv"
$Py = Join-Path $Venv "Scripts\python.exe"

if (-not (Test-Path $Py)) {
    python -m venv $Venv
    & $Py -m pip install -U pip
}

# CUDA 12.8 build: works with current NVIDIA drivers (tested on RTX 3090).
& $Py -m pip install torch --index-url https://download.pytorch.org/whl/cu128
& $Py -m pip install "transformers[torch,audio]>=5.27.0"
# The kernels hub needs Triton (no Windows build); native-server.py loads
# with use_kernels=False, so drop the package to avoid import surprises.
& $Py -m pip uninstall -y kernels 2>$null | Out-Null

Write-Host "Starting server on http://localhost:8000 (Ctrl+C to stop)..."
& $Py (Join-Path $Here "native-server.py")
