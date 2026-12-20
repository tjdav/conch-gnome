#!/usr/bin/env python3
"""conchd - the Conch helper: local text-to-speech and playback.

Speaks JSON-line commands on stdin and reports JSON-line events on stdout.

Commands:  speak, pause, resume, next, stop, quit
Events:    started, finished, error, download, download-progress,
           download-complete
"""

import argparse
import json
import os
import sys
import tempfile
import threading
import urllib.request
import wave
from pathlib import Path

import numpy as np

from cache import AudioCache, cache_key_prefix, make_key
from player import Player
from sentence import split_sentences

DATA_DIR = Path(os.environ.get(
    "XDG_DATA_HOME", Path.home() / ".local/share")) / "conch"
MODEL_DIR = DATA_DIR / "models"
MODEL_FILE = MODEL_DIR / "kokoro-v1.0.int8.onnx"
VOICES_FILE = MODEL_DIR / "voices-v1.0.bin"

MODEL_URL = ("https://github.com/thewh1teagle/kokoro-onnx/releases/download/"
             "model-files-v1.0/kokoro-v1.0.int8.onnx")
VOICES_URL = ("https://github.com/thewh1teagle/kokoro-onnx/releases/download/"
              "model-files-v1.0/voices-v1.0.bin")

MISSING_MODEL_MESSAGE = (
    "Voice model is not installed. Run: conchd --download-models")


def emit(event):
    json.dump(event, sys.stdout)
    sys.stdout.write("\n")
    sys.stdout.flush()


def download(url, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_suffix(destination.suffix + ".part")
    emit({"event": "download", "file": destination.name, "url": url})
    with urllib.request.urlopen(url) as response, open(partial, "wb") as out:
        total = int(response.headers.get("Content-Length") or 0)
        done = 0
        while True:
            chunk = response.read(1 << 20)
            if not chunk:
                break
            out.write(chunk)
            done += len(chunk)
            if total:
                emit({"event": "download-progress", "file": destination.name,
                      "done": done, "total": total})
    partial.rename(destination)
    emit({"event": "download-complete", "file": destination.name})


def download_models():
    download(MODEL_URL, MODEL_FILE)
    download(VOICES_URL, VOICES_FILE)


class StubProvider:
    """Dev-only tone provider, used with --stub when no model is installed."""

    def synthesize(self, text, params):
        from tts.base import AudioClip
        rate = 24000
        duration = min(2.0, 0.08 * len(text.split()) + 0.2)
        times = np.linspace(0, duration, int(rate * duration), endpoint=False)
        samples = (0.2 * np.sin(2 * np.pi * 440 * times)).astype(np.float32)
        return AudioClip(samples=samples, sample_rate=rate)

    def close(self):
        pass


class Providers:
    """Creates and caches TTS providers per engine."""

    def __init__(self, args):
        self._args = args
        self._kokoro = None

    def get(self, command):
        engine = command.get("engine") or "kokoro"

        if engine == "breeze":
            from tts.breeze import BreezeProvider, DEFAULT_URL
            url = (command.get("params") or {}).get("url") or DEFAULT_URL
            return BreezeProvider(url)

        if engine == "kokoro":
            if self._kokoro is None:
                if self._args.stub:
                    self._kokoro = StubProvider()
                elif not MODEL_FILE.exists() or not VOICES_FILE.exists():
                    raise RuntimeError(MISSING_MODEL_MESSAGE)
                else:
                    from tts.kokoro import KokoroProvider
                    self._kokoro = KokoroProvider(MODEL_FILE, VOICES_FILE)
            return self._kokoro

        raise ValueError(f"Unknown voice engine: {engine}")

    def close(self):
        if self._kokoro is not None:
            self._kokoro.close()
            self._kokoro = None


class Reader:
    """Turns text into a queue of spoken sentences."""

    def __init__(self, silent=False):
        self._player = Player(silent=silent)
        self._lock = threading.Lock()
        self._generation = 0
        self._sentences = []
        self._index = 0
        self._provider = None
        self._params = {}
        self._cache = AudioCache()
        self._cache_prefix = ""
        self._thread = None
        self._wav_dir = Path(tempfile.mkdtemp(prefix="conch-"))

    def speak(self, text, provider, params=None, engine="kokoro"):
        sentences = split_sentences(text)
        if not sentences:
            emit({"event": "finished"})
            return

        # Interrupt whatever is playing, then wait for the old worker to exit.
        self._player.request_stop()
        if self._thread is not None:
            self._thread.join(timeout=2)
        self._player.reset()

        with self._lock:
            self._generation += 1
            generation = self._generation
            self._sentences = sentences
            self._index = 0
            self._provider = provider
            self._params = params or {}
            self._cache_prefix = cache_key_prefix(engine, params)

        self._thread = threading.Thread(
            target=self._run, args=(generation,), daemon=True)
        self._thread.start()

        emit({
            "event": "sentences",
            "items": [{"index": i, "start": sentence.start,
                       "end": sentence.end}
                      for i, sentence in enumerate(sentences)],
        })

    def pause(self):
        self._player.pause()

    def resume(self):
        self._player.resume()

    def next(self):
        self._player.request_skip()

    def repeat(self):
        with self._lock:
            if self._index == 0:
                return
            self._index -= 1
        self._player.resume()
        self._player.request_skip()

    def jump(self, index):
        with self._lock:
            if not self._sentences:
                return
            self._index = max(0, min(index, len(self._sentences) - 1))
        self._player.resume()
        self._player.request_skip()

    def stop(self):
        self._player.request_stop()

    def quit(self):
        self._player.request_stop()
        if self._thread is not None:
            self._thread.join(timeout=2)
        self._player.close()

    def _run(self, generation):
        while True:
            with self._lock:
                if generation != self._generation:
                    return
                if self._index >= len(self._sentences):
                    emit({"event": "finished"})
                    return
                index = self._index
                sentence = self._sentences[index]
                self._index += 1
                total = len(self._sentences)
                provider = self._provider
                params = self._params
                cache_prefix = self._cache_prefix

            emit({"event": "started", "index": index, "total": total,
                  "text": sentence.text})

            key = make_key(prefix=cache_prefix, text=sentence.text)
            cached = self._cache.get(key)
            if cached is not None:
                try:
                    result = self._speak_cached(cached, sentence, index, total)
                except Exception as error:
                    emit({"event": "error", "message": str(error)})
                    return
                if result == "stopped":
                    return
                continue

            try:
                clip = provider.synthesize(sentence.text, params)
            except Exception as error:
                emit({"event": "error", "message": str(error)})
                return

            with self._lock:
                if generation != self._generation:
                    return

            path = self._write_wav(generation, index, clip)
            try:
                self._cache.put(key, path)
            except OSError:
                pass

            try:
                duration_ms = int(len(clip.samples) / clip.sample_rate * 1000)
                result = self._speak(path, sentence, index, total, duration_ms)
            except Exception as error:
                emit({"event": "error", "message": str(error)})
                return
            finally:
                try:
                    path.unlink()
                except OSError:
                    pass

            if result == "stopped":
                return

    def _speak_cached(self, path, sentence, index, total):
        return self._speak(path, sentence, index, total, _wav_duration_ms(path))

    def _speak(self, path, sentence, index, total, duration_ms):
        emit({"event": "speaking", "index": index, "total": total,
              "start": sentence.start, "end": sentence.end,
              "duration_ms": duration_ms, "text": sentence.text})
        return self._player.play(str(path))

    def _write_wav(self, generation, index, clip):
        path = self._wav_dir / f"{generation}-{index}.wav"
        samples = np.clip(np.asarray(clip.samples, dtype=np.float32), -1.0, 1.0)
        pcm = (samples * 32767).astype(np.int16)
        with wave.open(str(path), "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(clip.sample_rate)
            wav.writeframes(pcm.tobytes())
        return path


def _wav_duration_ms(path):
    with wave.open(str(path), "rb") as wav:
        return int(wav.getnframes() / wav.getframerate() * 1000)


def main():
    parser = argparse.ArgumentParser(description="Conch helper daemon")
    parser.add_argument("--download-models", action="store_true",
                        help="download the Kokoro model files and exit")
    parser.add_argument("--stub", action="store_true",
                        help="use a tone instead of the real voice (dev)")
    parser.add_argument("--silent", action="store_true",
                        help="use a fake audio sink (dev)")
    args = parser.parse_args()

    if args.download_models:
        download_models()
        return 0

    reader = Reader(silent=args.silent)
    providers = Providers(args)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            command = json.loads(line)
        except json.JSONDecodeError:
            emit({"event": "error", "message": f"Invalid command: {line}"})
            continue

        name = command.get("cmd")
        if name == "speak":
            try:
                provider = providers.get(command)
            except Exception as error:
                emit({"event": "error", "message": str(error)})
                continue
            reader.speak(command.get("text", ""), provider,
                         params=command.get("params"),
                         engine=command.get("engine") or "kokoro")
        elif name == "pause":
            reader.pause()
        elif name == "resume":
            reader.resume()
        elif name == "next":
            reader.next()
        elif name == "repeat":
            reader.repeat()
        elif name == "jump":
            reader.jump(int(command.get("index", 0)))
        elif name == "stop":
            reader.stop()
        elif name == "quit":
            break
        else:
            emit({"event": "error", "message": f"Unknown command: {name}"})

    reader.quit()
    providers.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
