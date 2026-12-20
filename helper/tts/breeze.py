"""Breeze TTS 2 provider, talking to a local Breeze streaming API."""

import mimetypes
import uuid
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

import numpy as np

from tts.base import AudioClip, TtsProvider

DEFAULT_URL = "http://127.0.0.1:7860"
DEFAULT_SAMPLE_RATE = 24000
TIMEOUT_SECONDS = 120


class BreezeProvider(TtsProvider):
    """Speaks through a Breeze TTS 2 streaming server on localhost.

    The server streams mono s16le PCM (see the X-Sample-Rate header) for a
    multipart request carrying text, an optional instruction, cfg scale, seed
    and an optional reference clip + transcript for voice cloning.
    """

    def __init__(self, url=DEFAULT_URL):
        self._url = url.rstrip("/")

    def synthesize(self, text, params):
        fields = {"text": text, "seed": str(params.get("seed", 42))}

        instruction = (params.get("instruction") or "").strip()
        if instruction:
            fields["instruction"] = instruction

        cfg_scale = params.get("cfg_scale")
        if cfg_scale is not None:
            fields["cfg_scale"] = str(cfg_scale)

        file_part = self._reference_part(params)

        boundary = uuid.uuid4().hex
        request = Request(
            f"{self._url}/v1/audio/speech",
            data=self._multipart(fields, boundary, file_part),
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
    def _reference_part(params):
        ref_audio = (params.get("ref_audio") or "").strip()
        ref_text = (params.get("ref_text") or "").strip()
        if not ref_audio and not ref_text:
            return None
        if not ref_audio or not ref_text:
            raise RuntimeError(
                "Breeze voice cloning needs both reference audio and its "
                "transcript.")

        path = Path(ref_audio)
        if not path.is_file():
            raise RuntimeError(f"Reference audio not found: {ref_audio}")

        content_type = mimetypes.guess_type(path.name)[0] or \
            "application/octet-stream"
        return (path.name, content_type, path.read_bytes())

    @staticmethod
    def _multipart(fields, boundary, file_part=None):
        parts = []
        for name, value in fields.items():
            parts.append(f"--{boundary}\r\n".encode())
            parts.append(
                f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode())
            parts.append(str(value).encode())
            parts.append(b"\r\n")

        if file_part is not None:
            filename, content_type, data = file_part
            parts.append(f"--{boundary}\r\n".encode())
            parts.append(
                f'Content-Disposition: form-data; name="ref_audio"; '
                f'filename="{filename}"\r\n'.encode())
            parts.append(f"Content-Type: {content_type}\r\n\r\n".encode())
            parts.append(data)
            parts.append(b"\r\n")

        parts.append(f"--{boundary}--\r\n".encode())
        return b"".join(parts)
