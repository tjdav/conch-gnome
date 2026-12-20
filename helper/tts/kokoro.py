"""Kokoro ONNX text-to-speech provider."""

from kokoro_onnx import Kokoro

from tts.base import AudioClip, TtsProvider

DEFAULT_VOICE = "af_heart"
DEFAULT_SPEED = 1.0
DEFAULT_LANGUAGE = "en-us"


class KokoroProvider(TtsProvider):
    def __init__(self, model_path, voices_path):
        self._kokoro = Kokoro(str(model_path), str(voices_path))

    def synthesize(self, text, params):
        samples, sample_rate = self._kokoro.create(
            text,
            voice=params.get("voice") or DEFAULT_VOICE,
            speed=params.get("speed") or DEFAULT_SPEED,
            lang=params.get("lang") or DEFAULT_LANGUAGE,
        )
        return AudioClip(samples=samples, sample_rate=sample_rate)
