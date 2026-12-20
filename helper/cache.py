"""Disk cache for synthesized audio, with LRU eviction."""

import hashlib
import json
import os
import shutil
import threading
from pathlib import Path

DEFAULT_MAX_BYTES = 200 * 1024 * 1024


def make_key(**parts):
    payload = json.dumps(parts, sort_keys=True, default=str)
    return hashlib.sha256(payload.encode()).hexdigest()


def cache_key_prefix(engine, params):
    """Key fragment for everything that shapes a voice's output.

    Reference audio is hashed by content so replacing the file invalidates
    the cache.
    """
    parts = dict(params or {})
    ref_audio = parts.get("ref_audio")
    if ref_audio:
        path = Path(ref_audio)
        if path.is_file():
            parts["ref_audio"] = hashlib.sha256(path.read_bytes()).hexdigest()
    return make_key(engine=engine, params=parts)


class AudioCache:
    """Stores WAV files by key and evicts the least recently used."""

    def __init__(self, directory=None, max_bytes=DEFAULT_MAX_BYTES):
        if directory is None:
            base = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache"))
            directory = base / "conch"
        self._directory = Path(directory)
        self._directory.mkdir(parents=True, exist_ok=True)
        self._max_bytes = max_bytes
        self._lock = threading.Lock()

    def get(self, key):
        path = self._path(key)
        if not path.is_file():
            return None
        try:
            os.utime(path)  # refresh for LRU ordering
        except OSError:
            pass
        return path

    def put(self, key, wav_path):
        destination = self._path(key)
        shutil.copyfile(wav_path, destination)
        self._evict()
        return destination

    def _path(self, key):
        return self._directory / f"{key}.wav"

    def _evict(self):
        with self._lock:
            files = sorted(self._directory.glob("*.wav"),
                           key=lambda path: path.stat().st_mtime)
            total = sum(path.stat().st_size for path in files)
            for path in files:
                if total <= self._max_bytes:
                    break
                size = path.stat().st_size
                try:
                    path.unlink()
                    total -= size
                except OSError:
                    pass
