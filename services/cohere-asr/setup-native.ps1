# Sets up the native (no Docker) Cohere Transcribe server on Windows.
# Requires Python 3.11+ on PATH. Creates services\cohere-asr\venv next to
# this script, installs torch for your GPU + transformers, then starts the
# server. Run from PowerShell:
#   .\setup-native.ps1              # NVIDIA GPU (CUDA 12.8)
#   .\setup-native.ps1 -Gpu intel   # Intel Arc GPU (XPU)
#   .\setup-native.ps1 -Gpu cpu     # no GPU
# Stop with Ctrl+C. To run again later:  .\venv\Scripts\python.exe native-server.py
# The API key is printed at start and kept in data\api-key.

param([ValidateSet("nvidia", "intel", "cpu")] [string]$Gpu = "nvidia")

$ErrorActionPreference = "Stop"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Venv = Join-Path $Here "venv"
$Py = Join-Path $Venv "Scripts\python.exe"

if (-not (Test-Path $Py)) {
    python -m venv $Venv
    & $Py -m pip install -U pip
}

switch ($Gpu) {
    # CUDA 12.8 build: works with current NVIDIA drivers (tested on RTX 3090).
    "nvidia" { & $Py -m pip install torch --index-url https://download.pytorch.org/whl/cu128; $env:DEVICE = "cuda" }
    # Intel GPUs (Arc A-series and newer); needs a current Intel graphics driver.
    "intel"  { & $Py -m pip install torch --index-url https://download.pytorch.org/whl/xpu; $env:DEVICE = "xpu" }
    "cpu"    { & $Py -m pip install torch --index-url https://download.pytorch.org/whl/cpu; $env:DEVICE = "cpu" }
}
& $Py -m pip install "transformers[audio]>=5.27.0"
# The kernels hub needs Triton (no Windows build); native-server.py loads
# with use_kernels=False, so drop the package to avoid import surprises.
& $Py -m pip uninstall -y kernels 2>$null | Out-Null

Write-Host "Starting server on http://localhost:8000 (Ctrl+C to stop)..."
& $Py (Join-Path $Here "native-server.py")
