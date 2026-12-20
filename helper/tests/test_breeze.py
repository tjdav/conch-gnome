"""Tests for the Breeze provider against a mock streaming server."""

import shutil
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from tts.breeze import BreezeProvider  # noqa: E402

SAMPLE_RATE = 24000
FRAMES = SAMPLE_RATE  # one second of audio
LAST = {}


class _Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length)
        LAST["body"] = body
        if self.path != "/v1/audio/speech" or b'name="text"' not in body:
            self.send_error(400)
            return

        pcm = (np.sin(np.linspace(0, 200, FRAMES)) * 8000).astype("<i2").tobytes()
        self.send_response(200)
        self.send_header("Content-Type", "audio/pcm")
        self.send_header("X-Sample-Rate", str(SAMPLE_RATE))
        self.send_header("X-Sample-Format", "s16le")
        self.send_header("Content-Length", str(len(pcm)))
        self.end_headers()
        self.wfile.write(pcm)

    def log_message(self, *args):
        pass


class BreezeProviderTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = HTTPServer(("127.0.0.1", 0), _Handler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def _provider(self):
        return BreezeProvider(f"http://127.0.0.1:{self.port}")

    def test_synthesizes_streamed_pcm(self):
        clip = self._provider().synthesize("Hello there.", {})
        self.assertEqual(clip.sample_rate, SAMPLE_RATE)
        self.assertEqual(len(clip.samples), FRAMES)
        self.assertLessEqual(float(np.abs(clip.samples).max()), 1.0)

    def test_forwards_engine_params(self):
        self._provider().synthesize("Hi.", {
            "instruction": "Speak slowly",
            "cfg_scale": 4.0,
            "seed": 7,
        })
        body = LAST["body"]
        self.assertIn(b'name="instruction"', body)
        self.assertIn(b"Speak slowly", body)
        self.assertIn(b'name="cfg_scale"', body)
        self.assertIn(b"4.0", body)
        self.assertIn(b'name="seed"', body)

    def test_forwards_reference_audio(self):
        directory = tempfile.mkdtemp()
        try:
            path = Path(directory) / "reference.wav"
            path.write_bytes(b"RIFF-fake-wav")
            self._provider().synthesize("Hi.", {
                "ref_audio": str(path),
                "ref_text": "hi",
            })
            self.assertIn(b'name="ref_audio"; filename="reference.wav"',
                          LAST["body"])
        finally:
            shutil.rmtree(directory)

    def test_cloning_requires_both_parts(self):
        with self.assertRaises(RuntimeError):
            self._provider().synthesize("Hi.", {"ref_audio": "/tmp/x.wav"})
        with self.assertRaises(RuntimeError):
            self._provider().synthesize("Hi.", {"ref_text": "hello"})

    def test_missing_reference_file_raises(self):
        with self.assertRaises(RuntimeError):
            self._provider().synthesize("Hi.", {
                "ref_audio": "/nonexistent/x.wav",
                "ref_text": "hello",
            })

    def test_unreachable_server_raises(self):
        provider = BreezeProvider("http://127.0.0.1:1")
        with self.assertRaises(RuntimeError):
            provider.synthesize("Hello.", {})


if __name__ == "__main__":
    unittest.main()
