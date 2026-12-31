# Cohere Transcribe 2.0 Nano — local STT server

Speech-to-text for Poet, running on a machine of your own. The model is
**Cohere Transcribe 2.0 Nano**: 450M parameters, 14 languages, Apache 2.0.
It is served behind the OpenAI-compatible `POST /v1/audio/transcriptions`
endpoint, so Poet needs no special integration, just a URL and a key.

Pick the variant for the GPU you have:

| GPU | How | Word timestamps |
| --- | --- | --- |
| NVIDIA | `docker-compose.yml` (official vLLM image) | Yes |
| Intel Arc (for example an A310) | `docker-compose.xpu.yml`, or `setup-native.sh intel` / `setup-native.ps1 -Gpu intel` | No |
| None | `setup-native.sh cpu` / `setup-native.ps1 -Gpu cpu` (slow) | No |

The Intel and CPU variants run `native-server.py` on `transformers`. It has
the same endpoints as vLLM but answers `{"text": ...}` only. It can also show
live words while the learner speaks (see "Live words").

## The API key

Every request except `GET /health` needs `Authorization: Bearer <key>`.
The key works like a password you share between the two machines, and there
are two ways to get one:

- **Pick it yourself (easiest).** At setup, write a long password of your
  choice in `.env` (Docker) or the environment (native):
  `ASR_API_KEY=some-long-phrase-you-pick`. Give Poet the server's address and
  the same phrase (see "Link it from Poet"). Nothing to copy from logs.
- **Let the server make one.** With `ASR_API_KEY` unset, the first start makes
  a key, saves it and prints it in its log (`API key: asr-…`). To find it later:
  - NVIDIA Docker: `docker compose exec cohere-asr cat /keys/api-key`
  - Intel Docker: `docker compose -f docker-compose.xpu.yml exec cohere-asr-xpu cat /keys/api-key`
  - Native: `data/api-key` next to `native-server.py`, or
    `python native-server.py --print-key`
- **No key:** the native server accepts `ASR_API_KEY=off`. Use that only when
  nothing else on your network can reach the port.

The key travels in plain HTTP, so anyone who can watch traffic on your home
network could read it. That's fine for a home network you trust; put the
server behind HTTPS (for example a reverse proxy) if it's reachable from
anywhere else.

The key files (`data/`, `.env`) are git-ignored. Deleting the key file and
restarting makes a new key; update Poet's config to match.

## Start (NVIDIA, Docker)

```bash
cd services/cohere-asr
cp .env.example .env   # edit GPU_MEMORY_UTILIZATION for your card
docker compose up -d
docker compose logs -f cohere-asr   # ready at "Application startup complete"
```

Docker Desktop with the WSL2 backend passes the GPU through on Windows; on
Linux you need the NVIDIA Container Toolkit. First start downloads the ~1 GB
of weights into the `hf-cache` volume.

### VRAM budget (NVIDIA)

The weights in bf16 are about 0.9 GB. The default profile keeps the KV cache
tiny (`--max-num-seqs 2`, `--max-num-batched-tokens 2048`, `--enforce-eager`),
so the server should fit in **about 1 to 1.25 GB**. `GPU_MEMORY_UTILIZATION` is
a fraction of the *whole* GPU, so set it for your card:

| GPU memory | `GPU_MEMORY_UTILIZATION` | Reserved |
| --- | --- | --- |
| 24 GB (RTX 3090) | `0.05` | ~1.2 GB |
| 12 GB | `0.10` | ~1.2 GB |
| 8 GB (RTX 3060) | `0.15` | ~1.2 GB |
| 6 GB | `0.20` | ~1.2 GB |
| 4 GB | `0.30` | ~1.2 GB |

If it fails with `Free memory … less than desired GPU memory utilization`,
lower the value or free other GPU processes. For many users at once, raise
`GPU_MEMORY_UTILIZATION`, `MAX_NUM_SEQS` and `MAX_NUM_BATCHED_TOKENS` and set
`ENFORCE_EAGER=0`.

## Start (Intel Arc, Docker)

The host needs the Intel GPU kernel driver (`i915` or `xe`), so that `/dev/dri`
exists. Check with `ls /dev/dri` (you should see `renderD128`). The image brings
Intel's compute runtime and PyTorch's Intel GPU (XPU) build itself.

```bash
cd services/cohere-asr
cp .env.example .env
docker compose -f docker-compose.xpu.yml up -d --build
docker compose -f docker-compose.xpu.yml logs -f cohere-asr-xpu   # "serving on … on xpu"
```

If the log says `on cpu` instead of `on xpu`, the container can't see the GPU:
check `/dev/dri` on the host, and on hosts that restrict it add the host's
`render` group id under `group_add` in `docker-compose.xpu.yml`.

About 0.9 GB of the A310's 4 GB goes to this model; leave room for the other
models that share the card.

## Start (native, no Docker)

```bash
./setup-native.sh intel      # Linux: nvidia | intel | cpu
```

```powershell
.\setup-native.ps1 -Gpu intel   # Windows: nvidia | intel | cpu
```

Each creates `venv/`, installs torch for that GPU and `transformers`, then
starts the server. For an Intel GPU on Linux, install Intel's compute runtime
on the host first (Ubuntu 24.04: `ppa:kobuk-team/intel-graphics`, then
`libze-intel-gpu1 libze1 intel-opencl-icd`), and add yourself to the `render`
group. On Windows, a current Intel graphics driver is enough.

Env knobs: `PORT` (default 8000), `HOST` (default `0.0.0.0`), `MODEL_ID`,
`SERVED_MODEL_NAME` (default `cohere`), `DEVICE` (`auto|cuda|xpu|cpu`; auto
tries NVIDIA, then Intel, then CPU), `ASR_API_KEY`, `ASR_KEY_FILE`.

## Test it

```bash
./smoke-test.sh                      # downloads a sample clip
./smoke-test.sh /path/to/speech.wav  # or your own audio
```

It reads the key from `ASR_API_KEY` or `data/api-key`. Or by hand:

```bash
curl -s localhost:8000/v1/audio/transcriptions -H "Authorization: Bearer $KEY" \
  -F model=cohere -F language=en -F file=@speech.wav
```

`language` is one of `ar de el en es fr it ja ko nl pl pt vi zh`, or leave it
out to auto-detect (reliable on clips of 4 s or more).

## Live words

Cohere doesn't stream, so on its own the learner sees nothing until they stop
talking. With live words on, [TinyASR](https://github.com/dkaraush/tinyasr)
(Apache 2.0) writes the open sentence as they speak, on the CPU, and each
finished sentence goes to Cohere at once. Cohere's text replaces TinyASR's
sentence by sentence, so when the learner stops only the last sentence is
left to finish. Poet uses live words by itself when the server has them, and
records the usual way when it doesn't. The NVIDIA (vLLM) variant has none.

- **Cost:** a ~35 MB pack, downloaded once from Hugging Face, and about 100 MB
  of RAM. It runs on the CPU, so it leaves the GPU to Cohere.
- **Turn it on:** set `LIVE_MODEL` to a pack that holds the learner's language.
  `.env.example` sets `en-ru-uk` (English, Russian, Ukrainian). Other packs:
  `en-es-it-pt`, `fr-de`, `zh`, `ja`, `ko`, `ar`, `vi`, `el`, `pl-cs-sk`,
  `nl-sv-no-da-is-af`, `tr-az`, `hi-mr-ur`, and more in TinyASR's `models/`.
  A pack recognizes one language at a time: the one Poet asks for when the
  pack has it, else `LIVE_LANGUAGE`, else the pack's first.
- **Intel Docker:** the image builds TinyASR's library itself. Set
  `LIVE_MODEL` in `.env` and rebuild:
  `docker compose -f docker-compose.xpu.yml up -d --build`. The log says
  `live words: TinyASR en-ru-uk (en, ru, uk)`.
- **Native:** build the library once (needs git and Rust from
  [rustup.rs](https://rustup.rs)), then start the server with `LIVE_MODEL`:

  ```bash
  ./build-tinyasr.sh                     # Linux, macOS: lib/libtinyasr.so
  LIVE_MODEL=en-ru-uk ./setup-native.sh intel
  ```

  ```powershell
  .\build-tinyasr.ps1                   # Windows: lib\tinyasr.dll
  $env:LIVE_MODEL = "en-ru-uk"; .\setup-native.ps1 -Gpu intel
  ```

Env knobs: `LIVE_MODEL` (a pack name, or a path to a `.tzf` or `.tzf.gz`),
`LIVE_LANGUAGE`, `LIVE_THREADS` (default 2), `LIVE_MAX_SECONDS` (longest
utterance, default 600), `LIVE_SESSIONS` (at most this many at once, default
4), `LIVE_LIB`, `LIVE_MODEL_DIR`. The text changes a little when Cohere's
version of a sentence lands: that is expected. If Cohere fails on a sentence,
TinyASR's text stays.

The protocol, for other servers: `POST /v1/audio/live` (`{"language"}` →
`{"id", "sample_rate"}`), `POST /v1/audio/live/<id>` (raw 16 kHz mono 16-bit
PCM → transcript), `POST /v1/audio/live/<id>/finish` (→ final transcript),
`DELETE /v1/audio/live/<id>`. A transcript is
`{"segments": [{"text", "final"}], "partial", "done"}`, always the whole
utterance so far. Tests: `python -m unittest test_live` (no model needed).

## Link it from Poet

Declare the server in Poet's `openmaic.yml` (the file keeps its name). This is
the way that works for a server on another device: Poet refuses a local or
private address typed into **Settings → Voice**, but trusts one the server's
own config names.

```yaml
providers:
  cohere-asr:
    preset: cohere-asr
    baseUrl: http://192.168.1.50:8000/v1   # the speech machine's address
    apiKey: ${COHERE_ASR_API_KEY}

slots:
  asr: cohere-asr
```

Put the key in Poet's environment (`.env.local`, or the Docker env file):
`COHERE_ASR_API_KEY=asr-…`. Restart Poet. The mic in the composer and the
classroom chat now go to your server.

## Limits

- The NVIDIA (vLLM) variant transcribes whole recordings only; live words
  need the native or Intel Arc server. Long audio is chunked server-side.
- No speaker diarization and no free-form prompting.
- The NVIDIA variant refuses audio over 600 s or 50 MB (`MAX_AUDIO_DURATION_S`,
  `MAX_AUDIO_FILESIZE_MB`). The native server has no upload limit.
- The NVIDIA image (`vllm/vllm-openai:cohere-asr-v2`) runs with
  `--trust-remote-code`, so it runs code from the model's Hugging Face repo
  at start.
