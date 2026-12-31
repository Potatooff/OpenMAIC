"""Live words for the speech server: TinyASR streams, Cohere finishes.

TinyASR (github.com/dkaraush/tinyasr, Apache 2.0) is a ~35 MB int4 streaming
recognizer that runs on the CPU. While the learner speaks it gives the words of
the open sentence; when it closes a sentence, that sentence's audio is sent to
Cohere (the `finalize` function the server passes in), and Cohere's text
replaces TinyASR's. So Cohere runs once per sentence, while the learner is
still talking, and the last sentence is all that is left after they stop.

Off unless LIVE_MODEL is set. The server then answers:

    POST   /v1/audio/live            {"language": "en"}  -> {"id", "language", "sample_rate"}
    POST   /v1/audio/live/<id>       raw 16 kHz mono int16 PCM -> transcript
    POST   /v1/audio/live/<id>/finish                         -> transcript, done
    DELETE /v1/audio/live/<id>                                 -> stopped, nothing kept

A transcript is {"segments": [{"text", "final"}], "partial": "...", "done": bool}:
the whole utterance so far, so a lost answer costs nothing. A segment is final
once Cohere's text is in (or TinyASR's, kept when Cohere fails).

Env: LIVE_MODEL (a TinyASR pack such as en-ru-uk, or a path to a .tzf or
.tzf.gz file), LIVE_LANGUAGE (when the request names none the pack has; default
the pack's first), LIVE_LIB (path to libtinyasr; default lib/ next to this
file), LIVE_MODEL_DIR (where downloaded packs are kept; default data/tinyasr),
LIVE_THREADS (CPU threads for TinyASR; default 2), LIVE_MAX_SECONDS (longest
utterance; default 600), LIVE_SESSIONS (at most this many at once; default 4).
"""

import array
import ctypes
import gzip
import json
import os
import queue
import re
import secrets
import shutil
import sys
import threading
import time
import urllib.request

SAMPLE_RATE = 16000
HERE = os.path.dirname(os.path.abspath(__file__))
PACKS_URL = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/"
# Audio kept around a sentence when it goes to Cohere, in seconds.
PAD_BEFORE = 0.3
PAD_AFTER = 0.3
# A session nobody has sent audio to for this long is dropped.
IDLE_SECONDS = 60


class LiveError(Exception):
    """A refusal with its HTTP status; the message is safe to send back."""

    def __init__(self, status: int, message: str, kind: str = "invalid_request"):
        super().__init__(message)
        self.status = status
        self.kind = kind


def _lib_name() -> str:
    if sys.platform == "win32":
        return "tinyasr.dll"
    if sys.platform == "darwin":
        return "libtinyasr.dylib"
    return "libtinyasr.so"


def _fetch(url: str, dest: str) -> None:
    print(f"downloading {url} ...", flush=True)
    tmp = dest + ".part"
    with urllib.request.urlopen(url, timeout=60) as response, open(tmp, "wb") as out:
        shutil.copyfileobj(response, out)
    os.replace(tmp, dest)


def _unpacked(path_or_pack: str, model_dir: str) -> str:
    """The path of an uncompressed model file, downloading a named pack once."""
    os.makedirs(model_dir, exist_ok=True)
    if re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", path_or_pack) and not os.path.exists(path_or_pack):
        name = path_or_pack
        ext = ".onnx" if name == "silero_vad" else ".tzf"
        plain = os.path.join(model_dir, name + ext)
        if not os.path.exists(plain):
            packed = plain + ".gz"
            if not os.path.exists(packed):
                _fetch(PACKS_URL + name + ext + ".gz", packed)
            _gunzip(packed, plain)
            os.unlink(packed)
        return plain
    if path_or_pack.endswith(".gz"):
        plain = os.path.join(model_dir, os.path.basename(path_or_pack)[:-3])
        if not os.path.exists(plain):
            _gunzip(path_or_pack, plain)
        return plain
    return path_or_pack


def _gunzip(src: str, dest: str) -> None:
    tmp = dest + ".part"
    with gzip.open(src, "rb") as packed, open(tmp, "wb") as out:
        shutil.copyfileobj(packed, out)
    os.replace(tmp, dest)


class TinyASR:
    """The library and one loaded model, shared by every session."""

    def __init__(self, lib_path: str, model_path: str, vad_path: str, threads: int):
        lib = ctypes.CDLL(lib_path)
        vp, cp, sz = ctypes.c_void_p, ctypes.c_char_p, ctypes.c_size_t
        lib.tinyasr_load.restype = vp
        lib.tinyasr_load.argtypes = [cp, sz, cp, sz, cp, sz]
        lib.tinyasr_set_threads.argtypes = [vp, ctypes.c_uint32]
        lib.tinyasr_lang_count.restype = ctypes.c_uint32
        lib.tinyasr_lang_count.argtypes = [vp]
        lib.tinyasr_lang.restype = cp
        lib.tinyasr_lang.argtypes = [vp, ctypes.c_uint32]
        lib.tinyasr_session_new.restype = vp
        lib.tinyasr_session_new.argtypes = [vp, cp, vp, ctypes.c_uint32, ctypes.c_int, cp, sz]
        lib.tinyasr_session_push.restype = cp
        lib.tinyasr_session_push.argtypes = [vp, ctypes.POINTER(ctypes.c_float), sz]
        lib.tinyasr_session_finish.restype = cp
        lib.tinyasr_session_finish.argtypes = [vp]
        lib.tinyasr_session_lang.restype = cp
        lib.tinyasr_session_lang.argtypes = [vp]
        lib.tinyasr_session_free.argtypes = [vp]
        self.lib = lib
        err = ctypes.create_string_buffer(512)
        # From memory, not by path: no path encoding to get wrong on Windows.
        with open(model_path, "rb") as handle:
            model = handle.read()
        with open(vad_path, "rb") as handle:
            vad = handle.read()
        self.models = lib.tinyasr_load(model, len(model), vad, len(vad), err, len(err))
        del model, vad
        if not self.models:
            raise RuntimeError(f"TinyASR could not load {model_path}: {err.value.decode(errors='replace')}")
        if threads > 1:
            lib.tinyasr_set_threads(self.models, threads)
        count = lib.tinyasr_lang_count(self.models)
        self.languages = [lib.tinyasr_lang(self.models, i).decode() for i in range(count)]

    def language_for(self, wanted: str | None, fallback: str | None) -> str:
        """The pack's code for the language asked for, else the fallback's, else its first."""
        by_lower = {code.lower(): code for code in self.languages}
        for candidate in (wanted, fallback):
            if candidate and candidate.lower() in by_lower:
                return by_lower[candidate.lower()]
        return self.languages[0]

    def open(self, language: str):
        err = ctypes.create_string_buffer(512)
        handle = self.lib.tinyasr_session_new(self.models, language.encode(), None, 0, 0, err, len(err))
        if not handle:
            raise RuntimeError(err.value.decode(errors="replace"))
        return handle

    def push(self, handle, samples: array.array) -> list:
        if not samples:
            return []
        buf = (ctypes.c_float * len(samples)).from_buffer(samples)
        out = self.lib.tinyasr_session_push(handle, buf, len(samples))
        return json.loads(out) if out else []

    def finish(self, handle) -> list:
        out = self.lib.tinyasr_session_finish(handle)
        return json.loads(out) if out else []

    def close(self, handle) -> None:
        self.lib.tinyasr_session_free(handle)


def _words_text(words: list) -> str:
    text = ""
    for word in words:
        piece = word.get("text", "")
        text += piece if (not text or word.get("join")) else " " + piece
    return text.strip()


class LiveSession:
    def __init__(self, engine: TinyASR, language: str, final_language: str | None, max_seconds: int):
        self.engine = engine
        self.language = language
        self.final_language = final_language
        self.max_samples = max_seconds * SAMPLE_RATE
        self.handle = engine.open(language)
        self.audio = array.array("h")  # everything heard, for the sentences Cohere reads
        self.segments: list[dict] = []
        self.partial = ""
        self.done = False
        self.last_used = time.monotonic()
        self.lock = threading.Lock()
        self.changed = threading.Condition(self.lock)

    # Called with self.lock held.
    def _take(self, events: list, finalizer: "Finalizer") -> None:
        for event in events:
            kind = event.get("type")
            if kind == "commit" and event.get("words"):
                words = event["words"]
                segment = {
                    "text": _words_text(words),
                    "final": False,
                    "start": max(0.0, float(words[0]["start"]) - PAD_BEFORE),
                    "end": float(words[-1]["end"]) + PAD_AFTER,
                }
                self.segments.append(segment)
                finalizer.submit(self, segment)
            elif kind == "partial":
                self.partial = _words_text(event.get("open", []) + event.get("tail", []))

    def push(self, pcm: bytes, finalizer: "Finalizer") -> dict:
        if len(pcm) % 2:
            raise LiveError(400, "audio must be 16-bit PCM (an even number of bytes)")
        chunk = array.array("h")
        chunk.frombytes(pcm)
        if sys.byteorder == "big":
            chunk.byteswap()
        with self.lock:
            if self.done:
                raise LiveError(409, "this live transcription is finished")
            if len(self.audio) + len(chunk) > self.max_samples:
                raise LiveError(413, "the utterance is too long for live transcription", "too_long")
            self.last_used = time.monotonic()
            self.audio.extend(chunk)
            floats = array.array("f", (sample / 32768.0 for sample in chunk))
            self._take(self.engine.push(self.handle, floats), finalizer)
            return self.state()

    def finish(self, finalizer: "Finalizer", timeout: float) -> dict:
        with self.lock:
            if not self.done:
                self.done = True
                self._take(self.engine.finish(self.handle), finalizer)
                self.partial = ""
                self.engine.close(self.handle)
                self.handle = None
            deadline = time.monotonic() + timeout
            while not all(s["final"] for s in self.segments):
                left = deadline - time.monotonic()
                if left <= 0:
                    # Cohere is too slow: keep TinyASR's text for what is left.
                    for segment in self.segments:
                        segment["final"] = True
                    break
                self.changed.wait(left)
            return self.state()

    def stop(self) -> None:
        with self.lock:
            if not self.done:
                self.done = True
                self.engine.close(self.handle)
                self.handle = None
            for segment in self.segments:
                segment["final"] = True  # nothing more is wanted from Cohere
            self.changed.notify_all()

    def clip(self, segment: dict) -> bytes:
        """The 16-bit PCM of a sentence (called with self.lock held)."""
        start = int(segment["start"] * SAMPLE_RATE)
        end = min(len(self.audio), int(segment["end"] * SAMPLE_RATE))
        piece = self.audio[start:end]
        if sys.byteorder == "big":
            piece.byteswap()
        return piece.tobytes()

    def state(self) -> dict:
        return {
            "segments": [{"text": s["text"], "final": s["final"]} for s in self.segments],
            "partial": self.partial,
            "done": self.done and all(s["final"] for s in self.segments),
        }


class Finalizer:
    """One thread that hands finished sentences to Cohere, oldest first."""

    def __init__(self, finalize):
        self.finalize = finalize
        self.jobs: queue.Queue = queue.Queue()
        threading.Thread(target=self._run, name="live-finalize", daemon=True).start()

    def submit(self, session: LiveSession, segment: dict) -> None:
        self.jobs.put((session, segment))

    def _run(self) -> None:
        while True:
            session, segment = self.jobs.get()
            with session.lock:
                if segment["final"]:
                    continue  # stopped meanwhile
                pcm = session.clip(segment)
            try:
                text = self.finalize(pcm, session.final_language).strip()
            except Exception as exc:  # keep TinyASR's words for this sentence
                print(f"live: Cohere failed on a sentence, keeping the live text: {exc}", flush=True)
                text = ""
            with session.lock:
                if text and not segment["final"]:
                    segment["text"] = text
                segment["final"] = True
                session.changed.notify_all()


class Live:
    """Every live session of the server."""

    def __init__(self, engine: TinyASR, finalize, final_languages: set[str], fallback_language: str | None,
                 max_seconds: int, max_sessions: int):
        self.engine = engine
        self.final_languages = final_languages
        self.fallback_language = fallback_language
        self.max_seconds = max_seconds
        self.max_sessions = max_sessions
        self.finalizer = Finalizer(finalize)
        self.sessions: dict[str, LiveSession] = {}
        self.lock = threading.Lock()

    def _reap(self) -> None:
        now = time.monotonic()
        for key, session in list(self.sessions.items()):
            if now - session.last_used > IDLE_SECONDS:
                session.stop()
                del self.sessions[key]

    def start(self, language: str | None) -> dict:
        with self.lock:
            self._reap()
            if len(self.sessions) >= self.max_sessions:
                raise LiveError(429, "too many live transcriptions at once", "busy")
            code = self.engine.language_for(language, self.fallback_language)
            base = code.split("-")[0].lower()
            final_language = base if base in self.final_languages else None
            session = LiveSession(self.engine, code, final_language, self.max_seconds)
            key = secrets.token_urlsafe(16)
            self.sessions[key] = session
        return {"id": key, "language": code, "sample_rate": SAMPLE_RATE}

    def _get(self, key: str) -> LiveSession:
        with self.lock:
            session = self.sessions.get(key)
        if session is None:
            raise LiveError(404, "no such live transcription", "not_found")
        return session

    def push(self, key: str, pcm: bytes) -> dict:
        return self._get(key).push(pcm, self.finalizer)

    def finish(self, key: str, timeout: float = 60.0) -> dict:
        session = self._get(key)
        try:
            return session.finish(self.finalizer, timeout)
        finally:
            with self.lock:
                self.sessions.pop(key, None)

    def stop(self, key: str) -> None:
        with self.lock:
            session = self.sessions.pop(key, None)
        if session is not None:
            session.stop()


def from_env(finalize, final_languages: set[str]) -> Live | None:
    """The live service the environment asks for, or None when LIVE_MODEL is unset."""
    model = os.environ.get("LIVE_MODEL", "").strip()
    if not model or model.lower() == "off":
        return None
    model_dir = os.environ.get("LIVE_MODEL_DIR") or os.path.join(HERE, "data", "tinyasr")
    lib_path = os.environ.get("LIVE_LIB") or os.path.join(HERE, "lib", _lib_name())
    if not os.path.exists(lib_path):
        raise RuntimeError(
            f"LIVE_MODEL is set but {lib_path} is missing: build TinyASR (see README, 'Live words')"
        )
    engine = TinyASR(
        lib_path,
        _unpacked(model, model_dir),
        _unpacked(os.environ.get("LIVE_VAD") or "silero_vad", model_dir),
        int(os.environ.get("LIVE_THREADS", "2")),
    )
    print(f"live words: TinyASR {model} ({', '.join(engine.languages)})", flush=True)
    return Live(
        engine,
        finalize,
        final_languages,
        os.environ.get("LIVE_LANGUAGE") or None,
        int(os.environ.get("LIVE_MAX_SECONDS", "600")),
        int(os.environ.get("LIVE_SESSIONS", "4")),
    )
