# Cohere Transcribe 2.0 Nano — local STT server

Speech-to-text for OpenMAIC, running on your own machine. The model is
**Cohere Transcribe 2.0 Nano**: 450M parameters, 14 languages, word-level
timestamps, Apache 2.0. It is served with the official
[vLLM image](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano-vllm)
behind the OpenAI-compatible `POST /v1/audio/transcriptions` endpoint, so the
OpenMAIC client needs no special integration — just a URL.

## VRAM budget

The weights in bf16 are ≈ 0.9 GB. The default compose profile keeps the KV
cache tiny (`--max-num-seqs 2`, `--max-num-batched-tokens 2048`,
`--enforce-eager`, no CUDA-graph capture), so the server should fit in
**~1–1.25 GB of VRAM**. `GPU_MEMORY_UTILIZATION` is a fraction of the *whole*
GPU, so set it for your card:

| GPU memory | `GPU_MEMORY_UTILIZATION` | Reserved |
| --- | --- | --- |
| 24 GB (RTX 3090) | `0.05` | ~1.2 GB |
| 12 GB | `0.10` | ~1.2 GB |
| 8 GB (RTX 3060) | `0.15` | ~1.2 GB |
| 6 GB | `0.20` | ~1.2 GB |
| 4 GB | `0.30` | ~1.2 GB |
| 2 GB | `0.55` | ~1.1 GB |

If the server fails to start with `Free memory … less than desired GPU memory
utilization`, lower the value (or free other GPU processes). Check what the
container actually uses with `nvidia-smi` while it serves.

## Start (Docker)

```bash
cd services/cohere-asr
cp .env.example .env   # edit GPU_MEMORY_UTILIZATION for your card
docker compose up -d
docker compose logs -f cohere-asr   # ready at "Application startup complete"
```

## Start (native, no Docker)

If Docker Desktop/WSL is unavailable, run the same model directly on
Windows with `transformers` — same wire API, same ~0.9 GB of bf16 weights
(measured ~850 MB of VRAM alongside another GPU workload on an RTX 3090):

```powershell
cd services/cohere-asr
.\setup-native.ps1   # creates venv, installs CUDA torch + transformers, starts server
```

Or with a venv you already have: `python native-server.py`. Env knobs:
`PORT` (default 8000), `MODEL_ID`, `SERVED_MODEL_NAME` (default `cohere`),
`DEVICE` (`auto|cuda|cpu`). The model loads with `use_kernels=False` — the
kernels hub needs Triton, which has no Windows build.

First start downloads the ~1 GB of weights into the `hf-cache` volume.
On Windows, Docker Desktop with the WSL2 backend passes the GPU through;
on Linux you need the NVIDIA Container Toolkit.

## Test it

```bash
./smoke-test.sh                      # downloads a sample clip
./smoke-test.sh /path/to/speech.wav  # or your own audio
```

Or by hand:

```bash
curl -s localhost:8000/v1/audio/transcriptions \
  -F model=cohere -F language=en -F file=@speech.wav

# with word timestamps (80 ms resolution):
curl -s localhost:8000/v1/audio/transcriptions \
  -F model=cohere -F language=en -F response_format=verbose_json \
  -F 'timestamp_granularities[]=word' -F file=@speech.wav
```

`language` is one of `ar de el en es fr it ja ko nl pl pt vi zh`, or omit it
to auto-detect (auto-detection is reliable on clips ≥ 4 s; pass an explicit
language for shorter clips when you know it). Omit `response_format` for plain
`{"text": "..."}`.

## Link it from OpenMAIC

1. Start this server (above).
2. In OpenMAIC: **Settings → Voice → Speech-to-text (ASR) → Cohere Transcribe**.
3. Base URL: `http://localhost:8000/v1` (the preset default), model
   `cohere`, no API key. Save — the mic in the composer and classroom chat
   now transcribe locally.

The app only talks to the server through `POST {baseUrl}/audio/transcriptions`
(multipart `file`, `model`, optional `language`, `response_format=json`), so
any other OpenAI-compatible transcription server can be linked the same way
via a custom ASR provider.

## Throughput profile (optional)

The defaults favour a small footprint over speed. For many concurrent users,
raise the knobs in `.env` (`GPU_MEMORY_UTILIZATION=0.9`, `MAX_NUM_SEQS=1024`,
`MAX_NUM_BATCHED_TOKENS=16384`) and drop `--enforce-eager` — see the tuned
command in the
[vLLM model repo](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano-vllm).

## Limits

- Offline transcription only (no streaming); long audio is chunked server-side.
- No speaker diarization, no free-form prompting — language and
  verbatim/clean mode are the only controls.
- Audio over 600 s or 50 MB is refused (tunable via
  `MAX_AUDIO_DURATION_S` / `MAX_AUDIO_FILESIZE_MB` in `.env`).
