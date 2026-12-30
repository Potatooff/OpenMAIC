#!/usr/bin/env python3
"""Cohere Transcribe 2.0 Nano — native (no Docker) OpenAI-compatible server.

Same wire API as the Docker/vLLM variant: GET /health, GET /v1/models,
POST /v1/audio/transcriptions (multipart: file, model, optional language).
Loads the 450M model in bf16 on CUDA (~0.9 GB weights) and falls back to
CPU if no GPU is available. Run with the venv from setup-native.ps1:

    .\\venv\\Scripts\\python.exe native-server.py

Env: MODEL_ID, PORT (default 8000), SERVED_MODEL_NAME (default cohere),
DEVICE (auto|cuda|cpu), MAX_AUDIO_SECONDS (default 600).
"""

import io
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import torch
from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

MODEL_ID = os.environ.get("MODEL_ID", "CohereLabs/cohere-transcribe-2.0-nano")
SERVED_MODEL_NAME = os.environ.get("SERVED_MODEL_NAME", "cohere")
PORT = int(os.environ.get("PORT", "8000"))
MAX_AUDIO_SECONDS = float(os.environ.get("MAX_AUDIO_SECONDS", "600"))

LANGUAGES = {
    "ar", "de", "el", "en", "es", "fr", "it", "ja", "ko", "nl", "pl", "pt", "vi", "zh",
}

_processor = None
_model = None
_device = None
_load_lock = threading.Lock()


def _load():
    global _processor, _model, _device
    if _model is not None:
        return
    with _load_lock:
        if _model is not None:
            return
        want = os.environ.get("DEVICE", "auto").lower()
        _device = "cuda" if (want == "cuda" or (want == "auto" and torch.cuda.is_available())) else "cpu"
        print(f"loading {MODEL_ID} on {_device} (bf16)...", flush=True)
        _processor = AutoProcessor.from_pretrained(MODEL_ID)
        # use_kernels=False: the kernels hub needs Triton, which has no
        # Windows build; plain PyTorch kernels are plenty for 450M params.
        _model = AutoModelForSpeechSeq2Seq.from_pretrained(
            MODEL_ID, dtype=torch.bfloat16, device_map=_device, use_kernels=False
        )
        _model.eval()
        print("ready", flush=True)


def transcribe(audio_bytes: bytes, filename: str, language: str | None) -> str:
    _load()
    # The processor loads audio from a path/URL or a 16 kHz mono array;
    # save the upload to a temp file so any container format is decoded.
    import tempfile

    suffix = os.path.splitext(filename or "audio.wav")[1] or ".wav"
    tmp = tempfile.NamedTemporaryFile(suffix=suffix, delete=False)
    try:
        tmp.write(audio_bytes)
        tmp.close()  # Windows: the decoder needs the file closed first
        lang = language if language in LANGUAGES else None
        inputs = _processor.apply_transcription_request(tmp.name, language=lang).to(
            _model.device, dtype=_model.dtype
        )
    finally:
        os.unlink(tmp.name)
    with torch.inference_mode():
        outputs = _model.generate(**inputs)
    return _processor.decode(outputs, skip_special_tokens=True, audio_chunk_index=inputs["audio_chunk_index"])[0]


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

    def do_GET(self):
        if self.path == "/health":
            self._send_json(200, {"status": "ok"})
        elif self.path == "/v1/models":
            self._send_json(200, {"object": "list", "data": [{"id": SERVED_MODEL_NAME, "object": "model"}]})
        else:
            self._send_json(404, {"error": {"message": f"unknown path {self.path}"}})

    def do_POST(self):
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
    _load()  # fail fast on startup if the model cannot load
    print(f"serving on http://localhost:{PORT} as model '{SERVED_MODEL_NAME}'", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()
