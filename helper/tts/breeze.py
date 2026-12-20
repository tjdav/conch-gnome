"""Breeze TTS 2 provider, talking to a local Breeze streaming API."""

import uuid
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import numpy as np

from tts.base import AudioClip, TtsProvider

DEFAULT_URL = "http://127.0.0.1:7860"
DEFAULT_SAMPLE_RATE = 24000
TIMEOUT_SECONDS = 120


class BreezeProvider(TtsProvider):
    """Speaks through a Breeze TTS 2 streaming server on localhost.

    The server streams mono s16le PCM (see the X-Sample-Rate header). Kokoro
    voices do not apply here; Breeze's own `instruction` field is left for a
    later settings page.
    """

    def __init__(self, url=DEFAULT_URL):
        self._url = url.rstrip("/")

    def synthesize(self, text, voice=None, speed=None):
        boundary = uuid.uuid4().hex
        body = self._multipart({"text": text, "seed": "42"}, boundary)
        request = Request(
            f"{self._url}/v1/audio/speech",
            data=body,
            headers={"Content-Type":
                     f"multipart/form-data; boundary={boundary}"},
            method="POST",
        )

        chunks = []
        try:
            with urlopen(request, timeout=TIMEOUT_SECONDS) as response:
                sample_rate = int(response.headers.get("X-Sample-Rate")
                                  or DEFAULT_SAMPLE_RATE)
                while True:
                    data = response.read(1 << 16)
                    if not data:
                        break
                    chunks.append(data)
        except HTTPError as error:
            raise RuntimeError(
                f"Breeze server error: HTTP {error.code}") from error
        except URLError as error:
            raise RuntimeError(
                f"Breeze server not reachable at {self._url}: "
                f"{error.reason}") from error

        pcm = b"".join(chunks)
        if not pcm:
            raise RuntimeError("Breeze returned no audio")

        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        return AudioClip(samples=samples, sample_rate=sample_rate)

    @staticmethod
    def _multipart(fields, boundary):
        parts = []
        for name, value in fields.items():
            parts.append(f"--{boundary}\r\n".encode())
            parts.append(
                f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode())
            parts.append(str(value).encode())
            parts.append(b"\r\n")
        parts.append(f"--{boundary}--\r\n".encode())
        return b"".join(parts)
