"""Tests for the audio cache."""

import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from cache import AudioCache, cache_key_prefix, make_key  # noqa: E402


class CacheTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.mkdtemp()
        self.source = Path(self.directory) / "source.wav"
        self.source.write_bytes(b"x" * 100)
        self.cache_dir = Path(self.directory) / "cache"

    def tearDown(self):
        shutil.rmtree(self.directory)

    def test_make_key_is_stable(self):
        self.assertEqual(make_key(a=1, b=2), make_key(b=2, a=1))
        self.assertNotEqual(make_key(a=1), make_key(a=2))

    def test_put_and_get(self):
        cache = AudioCache(self.cache_dir)
        key = make_key(text="hello")
        self.assertIsNone(cache.get(key))
        path = cache.put(key, self.source)
        self.assertEqual(cache.get(key), path)
        self.assertEqual(path.read_bytes(), b"x" * 100)

    def test_lru_eviction(self):
        cache = AudioCache(self.cache_dir, max_bytes=250)
        first = cache.put(make_key(text="first"), self.source)
        os.utime(first, (1000, 1000))
        second = cache.put(make_key(text="second"), self.source)
        os.utime(second, (2000, 2000))
        # Total is 300 > 250, so the oldest entry is evicted.
        third = cache.put(make_key(text="third"), self.source)

        self.assertIsNone(cache.get(make_key(text="first")))
        self.assertIsNotNone(cache.get(make_key(text="second")))
        self.assertEqual(cache.get(make_key(text="third")), third)

    def test_prefix_hashes_reference_audio_by_content(self):
        reference = Path(self.directory) / "ref.wav"
        reference.write_bytes(b"voice one")
        first = cache_key_prefix("breeze", {"ref_audio": str(reference)})
        reference.write_bytes(b"voice two")
        second = cache_key_prefix("breeze", {"ref_audio": str(reference)})
        self.assertNotEqual(first, second)


if __name__ == "__main__":
    unittest.main()
