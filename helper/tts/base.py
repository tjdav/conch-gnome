"""Common interface for text-to-speech providers."""

from abc import ABC, abstractmethod
from dataclasses import dataclass

import numpy as np


@dataclass
class AudioClip:
    """Mono float32 PCM in [-1, 1]."""

    samples: np.ndarray
    sample_rate: int


class TtsProvider(ABC):
    """A local text-to-speech engine."""

    @abstractmethod
    def synthesize(self, text, voice=None, speed=None):
        """Render text into an AudioClip."""

    def close(self):
        """Release resources held by the provider."""
