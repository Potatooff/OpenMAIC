"""Tests of live.py's sessions with a stand-in for TinyASR and Cohere.

    python -m unittest test_live      (stdlib only; no model, no GPU)
"""

import array
import threading
import time
import unittest

import live


class FakeEngine:
    """Says "word" for every 0.5 s of audio and ends a sentence every 2 s."""

    languages = ["en", "ru", "uk"]

    def language_for(self, wanted, fallback):
        return live.TinyASR.language_for(self, wanted, fallback)

    def open(self, language):
        return {"heard": 0, "said": []}

    def push(self, handle, samples):
        events = []
        before = handle["heard"]
        handle["heard"] += len(samples)
        for mark in range(before // 8000 + 1, handle["heard"] // 8000 + 1):
            handle["said"].append({"text": f"w{mark}", "start": (mark - 1) * 0.5, "end": mark * 0.5})
            if mark % 4 == 0:
                events.append({"type": "commit", "words": handle["said"]})
                handle["said"] = []
        events.append({"type": "partial", "open": list(handle["said"]), "tail": []})
        return events

    def finish(self, handle):
        if not handle["said"]:
            return []
        return [{"type": "commit", "words": handle.pop("said")}, {"type": "partial", "open": [], "tail": []}]

    def close(self, handle):
        handle["closed"] = True


def pcm(seconds):
    return array.array("h", [1000] * int(seconds * live.SAMPLE_RATE)).tobytes()


class LiveTest(unittest.TestCase):
    def make(self, finalize, **kwargs):
        options = {"final_languages": {"en"}, "fallback_language": None, "max_seconds": 600, "max_sessions": 4}
        options.update(kwargs)
        return live.Live(FakeEngine(), finalize, **options)

    def test_cohere_replaces_each_sentence(self):
        heard = []

        def finalize(audio, language):
            heard.append((len(audio) // 2 / live.SAMPLE_RATE, language))
            return "Cohere."

        service = self.make(finalize)
        started = service.start("EN")
        self.assertEqual(started["language"], "en")
        state = service.push(started["id"], pcm(2.5))
        self.assertEqual(state["segments"][0]["text"], "w1 w2 w3 w4")
        self.assertEqual(state["partial"], "w5")
        state = service.finish(started["id"])
        self.assertTrue(state["done"])
        self.assertEqual([s["text"] for s in state["segments"]], ["Cohere.", "Cohere."])
        # The first sentence spans 0-2 s, padded at its end only (it starts at 0).
        self.assertAlmostEqual(heard[0][0], 2.3, places=2)
        self.assertEqual(heard[0][1], "en")
        with self.assertRaises(live.LiveError) as caught:
            service.push(started["id"], pcm(0.1))
        self.assertEqual(caught.exception.status, 404)

    def test_live_text_stays_when_cohere_fails(self):
        def finalize(audio, language):
            raise RuntimeError("no GPU")

        service = self.make(finalize)
        key = service.start(None)["id"]
        service.push(key, pcm(2))
        state = service.finish(key)
        self.assertEqual(state["segments"], [{"text": "w1 w2 w3 w4", "final": True}])

    def test_finish_gives_up_on_a_slow_cohere(self):
        release = threading.Event()

        def finalize(audio, language):
            release.wait(5)
            return "late"

        service = self.make(finalize)
        key = service.start("ru")["id"]
        service.push(key, pcm(2))
        started = time.monotonic()
        state = service.finish(key, timeout=0.2)
        release.set()
        self.assertLess(time.monotonic() - started, 2)
        self.assertEqual(state["segments"], [{"text": "w1 w2 w3 w4", "final": True}])

    def test_language_outside_cohere_is_left_to_detection(self):
        seen = []
        service = self.make(lambda audio, language: seen.append(language) or "x")
        key = service.start("uk")["id"]
        service.push(key, pcm(2))
        service.finish(key)
        self.assertEqual(seen, [None])

    def test_limits(self):
        service = self.make(lambda audio, language: "x", max_seconds=1, max_sessions=1)
        key = service.start("fr")["id"]  # not in the pack: its first language
        with self.assertRaises(live.LiveError) as caught:
            service.start("en")
        self.assertEqual(caught.exception.status, 429)
        with self.assertRaises(live.LiveError) as caught:
            service.push(key, pcm(1.5))
        self.assertEqual(caught.exception.status, 413)
        with self.assertRaises(live.LiveError):
            service.push(key, b"\x00")  # half a sample
        service.stop(key)
        service.start("en")  # the stopped one no longer counts


if __name__ == "__main__":
    unittest.main()
