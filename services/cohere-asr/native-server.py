#!/usr/bin/env python3
"""Cohere Transcribe 2.0 Nano — native (no Docker) OpenAI-compatible server.

The same endpoints as the Docker/vLLM variant: GET /health, GET /v1/models,
POST /v1/audio/transcriptions (multipart: file, model, optional language).
It answers {"text": ...} only: no verbose_json and no word timestamps.
Loads the 450M model in bf16 (~0.9 GB weights) on an NVIDIA GPU (cuda), an
Intel Arc GPU (xpu) or the CPU, whichever is found first. Run it with the venv
from setup-native.ps1 / setup-native.sh, or in Docker (Dockerfile.xpu):

    python native-server.py              # serve
    python native-server.py --print-key  # print the API key and exit

Every request except GET /health needs the API key as
`Authorization: Bearer <key>`. The key is ASR_API_KEY when set; otherwise it
is read from ASR_KEY_FILE (default: data/api-key next to this file), and made
and saved there on first start. ASR_API_KEY=off turns the check off (only for
a server that nothing else on the network can reach).

Env: MODEL_ID, PORT (default 8000), HOST (default 0.0.0.0), SERVED_MODEL_NAME
(default cohere), DEVICE (auto|cuda|xpu|cpu), ASR_API_KEY, ASR_KEY_FILE.

With LIVE_MODEL set, it also streams live words (live.py): TinyASR on the CPU
while the learner speaks, then Cohere's text for each finished sentence.
"""

import argparse
import hmac
import os
import secrets
import sys
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import torch
from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

import live as live_words

MODEL_ID = os.environ.get("MODEL_ID", "CohereLabs/cohere-transcribe-2.0-nano")
SERVED_MODEL_NAME = os.environ.get("SERVED_MODEL_NAME", "cohere")
PORT = int(os.environ.get("PORT", "8000"))
HOST = os.environ.get("HOST", "0.0.0.0")
HERE = os.path.dirname(os.path.abspath(__file__))
KEY_FILE = os.environ.get("ASR_KEY_FILE") or os.path.join(HERE, "data", "api-key")

LANGUAGES = {
    "ar", "de", "el", "en", "es", "fr", "it", "ja", "ko", "nl", "pl", "pt", "vi", "zh",
}

_processor = None
_model = None
_device = None
_load_lock = threading.Lock()
# One transcription at a time: the threads share one model on one GPU.
_infer_lock = threading.Lock()


def resolve_api_key() -> str | None:
    """The key requests must carry, or None when the check is off.

    ASR_API_KEY wins; otherwise the key file is read, or made on first start
    (readable by its owner only) so the operator can always find it there.
    """
    env_key = os.environ.get("ASR_API_KEY", "").strip()
    if env_key.lower() == "off":
        return None
    if env_key:
        return env_key
    try:
        with open(KEY_FILE, encoding="utf-8") as handle:
            saved = handle.read().strip()
        if saved:
            return saved
    except FileNotFoundError:
        pass
    key = "asr-" + secrets.token_urlsafe(32)
    os.makedirs(os.path.dirname(KEY_FILE) or ".", exist_ok=True)
    fd = os.open(KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write(key + "\n")
    return key


API_KEY: str | None = None


def pick_device() -> str:
    """auto: an NVIDIA GPU, then an Intel GPU, then the CPU."""
    want = os.environ.get("DEVICE", "auto").lower()
    if want in ("cuda", "xpu", "cpu"):
        return want
    if torch.cuda.is_available():
        return "cuda"
    if hasattr(torch, "xpu") and torch.xpu.is_available():
        return "xpu"
    return "cpu"


def _load():
    global _processor, _model, _device
    if _model is not None:
        return
    with _load_lock:
        if _model is not None:
            return
        _device = pick_device()
        print(f"loading {MODEL_ID} on {_device} (bf16)...", flush=True)
        _processor = AutoProcessor.from_pretrained(MODEL_ID)
        # use_kernels=False: the kernels hub needs Triton, which has no
        # Windows build; plain PyTorch kernels are plenty for 450M params.
        _model = AutoModelForSpeechSeq2Seq.from_pretrained(
            MODEL_ID, dtype=torch.bfloat16, device_map=_device, use_kernels=False
        )
        _model.eval()
        print("ready", flush=True)


def _decodeable_path(audio_bytes: bytes, filename: str) -> str:
    """Path to a WAV the processor can read. soundfile (the processor's
    decoder) cannot open WebM/Opus or other containers, so non-WAV uploads
    are transcoded to 16 kHz mono WAV with ffmpeg when it is on PATH.
    The caller owns the returned file and must delete it."""
    import shutil
    import subprocess
    import tempfile

    suffix = os.path.splitext(filename or "audio.wav")[1].lower() or ".wav"
    if suffix == ".wav":
        tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
        tmp.write(audio_bytes)
        tmp.close()
        return tmp.name
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError(
            f"cannot decode {suffix} uploads: install ffmpeg, or send WAV audio"
        )
    src = tempfile.NamedTemporaryFile(suffix=suffix, delete=False)
    try:
        src.write(audio_bytes)
        src.close()
        dst = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
        dst.close()
        subprocess.run(
            [ffmpeg, "-y", "-i", src.name, "-ar", "16000", "-ac", "1", dst.name],
            check=True,
            capture_output=True,
            timeout=120,
        )
        return dst.name
    finally:
        os.unlink(src.name)


def _transcribe_path(path: str, language: str | None) -> str:
    _load()
    lang = language if language in LANGUAGES else None
    inputs = _processor.apply_transcription_request(path, language=lang).to(
        _model.device, dtype=_model.dtype
    )
    with _infer_lock, torch.inference_mode():
        outputs = _model.generate(**inputs)
    return _processor.decode(outputs, skip_special_tokens=True, audio_chunk_index=inputs["audio_chunk_index"])[0]


def transcribe(audio_bytes: bytes, filename: str, language: str | None) -> str:
    # The processor loads audio from a path; save the upload to a temp file.
    path = _decodeable_path(audio_bytes, filename)
    try:
        return _transcribe_path(path, language)
    finally:
        os.unlink(path)


def transcribe_pcm16(pcm: bytes, language: str | None) -> str:
    """Cohere's text for 16 kHz mono 16-bit PCM: one sentence of live words."""
    import tempfile

    tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
    tmp.close()
    try:
        with wave.open(tmp.name, "wb") as out:
            out.setnchannels(1)
            out.setsampwidth(2)
            out.setframerate(live_words.SAMPLE_RATE)
            out.writeframes(pcm)
        return _transcribe_path(tmp.name, language)
    finally:
        os.unlink(tmp.name)


LIVE: "live_words.Live | None" = None


def _parse_multipart(body: bytes, boundary: str) -> dict[str, tuple[str, str, bytes]]:
    """Minimal multipart/form-data parser: field -> (filename, content_type, bytes)."""
    parts: dict[str, tuple[str, str, bytes]] = {}
    segments = body.split(b"--" + boundary.encode())
    for segment in segments[1:]:
        if segment.startswith(b"--"):
            break
        if segment.startswith(b"\r\n"):
            segment = segment[2:]
        header, _, data = segment.partition(b"\r\n\r\n")
        if data.endswith(b"\r\n"):
            data = data[:-2]
        headers = header.decode("latin-1")
        name = None
        filename = ""
        content_type = ""
        for line in headers.split("\r\n"):
            if line.lower().startswith("content-disposition:"):
                for token in line.split(";"):
                    token = token.strip()
                    if token.startswith("name="):
                        name = token[5:].strip('"')
                    elif token.startswith("filename="):
                        filename = token[9:].strip('"')
            elif line.lower().startswith("content-type:"):
                content_type = line.split(":", 1)[1].strip()
        if name:
            parts[name] = (filename, content_type, data)
    return parts


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # keep stdout quiet-ish
        print(f"{self.address_string()} {fmt % args}", flush=True)

    def _send_json(self, status: int, payload: dict):
        import json

        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self) -> bool:
        """Checks the bearer key; answers 401 itself when it is wrong."""
        if API_KEY is None:
            return True
        header = self.headers.get("Authorization", "")
        given = header[7:].strip() if header[:7].lower() == "bearer " else ""
        if given and hmac.compare_digest(given.encode(), API_KEY.encode()):
            return True
        # Drain the body so the connection stays usable for the reply.
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length > 0:
            self.rfile.read(length)
        self._send_json(401, {"error": {"message": "missing or wrong API key", "type": "invalid_api_key"}})
        return False

    def do_GET(self):
        if self.path == "/health":
            self._send_json(200, {"status": "ok"})
            return
        if not self._authorized():
            return
        if self.path == "/v1/models":
            self._send_json(200, {"object": "list", "data": [{"id": SERVED_MODEL_NAME, "object": "model"}]})
        else:
            self._send_json(404, {"error": {"message": f"unknown path {self.path}"}})

    def _read_body(self) -> bytes:
        length = int(self.headers.get("Content-Length", "0") or 0)
        return self.rfile.read(length) if length > 0 else b""

    def _live(self, method: str) -> bool:
        """Answers a /v1/audio/live request; False for any other path."""
        path = self.path.split("?", 1)[0]
        if path != "/v1/audio/live" and not path.startswith("/v1/audio/live/"):
            return False
        import json

        body = self._read_body()
        if LIVE is None:
            self._send_json(501, {"error": {"message": "live words are off (LIVE_MODEL unset)", "type": "live_off"}})
            return True
        parts = path[len("/v1/audio/live"):].strip("/").split("/")
        try:
            if method == "POST" and parts == [""]:
                request = json.loads(body or b"{}")
                language = request.get("language") if isinstance(request, dict) else None
                self._send_json(200, LIVE.start(language if isinstance(language, str) else None))
            elif method == "POST" and len(parts) == 1:
                self._send_json(200, LIVE.push(parts[0], body))
            elif method == "POST" and len(parts) == 2 and parts[1] == "finish":
                self._send_json(200, LIVE.finish(parts[0]))
            elif method == "DELETE" and len(parts) == 1:
                LIVE.stop(parts[0])
                self._send_json(200, {"stopped": True})
            else:
                self._send_json(404, {"error": {"message": f"unknown path {path}"}})
        except live_words.LiveError as exc:
            self._send_json(exc.status, {"error": {"message": str(exc), "type": exc.kind}})
        except ValueError:
            self._send_json(400, {"error": {"message": "the body must be JSON"}})
        return True

    def do_DELETE(self):
        if not self._authorized():
            return
        if not self._live("DELETE"):
            self._send_json(404, {"error": {"message": f"unknown path {self.path}"}})

    def do_POST(self):
        if not self._authorized():
            return
        if self._live("POST"):
            return
        if self.path != "/v1/audio/transcriptions":
            self._send_json(404, {"error": {"message": f"unknown path {self.path}"}})
            return
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length)
        content_type = self.headers.get("Content-Type", "")
        if "multipart/form-data" not in content_type or "boundary=" not in content_type:
            self._send_json(400, {"error": {"message": "multipart/form-data with boundary required"}})
            return
        boundary = content_type.split("boundary=", 1)[1].strip().strip('"')
        fields = _parse_multipart(body, boundary)
        if "file" not in fields:
            self._send_json(400, {"error": {"message": "missing 'file' field"}})
            return
        filename, _, audio = fields["file"]
        language = fields.get("language", ("", "", b""))[2].decode().strip() or None
        try:
            text = transcribe(audio, filename, language)
        except Exception as exc:  # surface as API error, not a crash
            import traceback

            traceback.print_exc()
            self._send_json(500, {"error": {"message": f"transcription failed: {exc}"}})
            return
        self._send_json(200, {"text": text})


def main():
    global API_KEY, LIVE
    parser = argparse.ArgumentParser(description="Cohere Transcribe server")
    parser.add_argument("--print-key", action="store_true", help="print the API key and exit")
    args = parser.parse_args()
    API_KEY = resolve_api_key()
    if args.print_key:
        print(API_KEY or "off")
        return
    _load()  # fail fast on startup if the model cannot load
    LIVE = live_words.from_env(transcribe_pcm16, LANGUAGES)
    if API_KEY is None:
        print("WARNING: ASR_API_KEY=off, anyone who can reach this port can use it", flush=True)
    else:
        source = "ASR_API_KEY" if os.environ.get("ASR_API_KEY", "").strip() else KEY_FILE
        print(f"API key ({source}): {API_KEY}", flush=True)
    print(f"serving on http://{HOST}:{PORT} as model '{SERVED_MODEL_NAME}' on {_device}", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
