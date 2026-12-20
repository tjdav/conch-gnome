"""Split text into speakable chunks, keeping offsets into the original text."""

import re
from dataclasses import dataclass

# Sentence ends followed by whitespace.
_SENTENCE_END = re.compile(r"(?<=[.!?\u2026])\s+")

# Words that end with a dot but do not end a sentence.
_ABBREVIATIONS = {
    "mr.", "mrs.", "ms.", "dr.", "prof.", "sr.", "jr.", "st.", "vs.",
    "etc.", "e.g.", "i.e.", "a.m.", "p.m.", "cf.", "ca.", "no.",
}

# Kokoro handles short inputs best; longer ones are split again.
MAX_CHUNK = 280


@dataclass(frozen=True)
class Sentence:
    """A speakable chunk and the span it came from in the original text.

    text is whitespace-normalized; [start, end) indexes the original text.
    """

    text: str
    start: int
    end: int


def split_sentences(text):
    """Return Sentence chunks for text."""
    sentences = []
    start = 0

    for match in _SENTENCE_END.finditer(text):
        raw = text[start:match.start()]
        stripped = raw.strip()
        if not stripped:
            start = match.end()
            continue
        if _ends_with_abbreviation(stripped):
            continue
        offset = start + (len(raw) - len(raw.lstrip()))
        sentences.append(_make_sentence(stripped, offset))
        start = match.end()

    tail = text[start:]
    stripped = tail.strip()
    if stripped:
        offset = start + (len(tail) - len(tail.lstrip()))
        sentences.append(_make_sentence(stripped, offset))

    return [chunk for sentence in sentences for chunk in _split_long(sentence)]


def _make_sentence(stripped, offset):
    return Sentence(" ".join(stripped.split()), offset, offset + len(stripped))


def _ends_with_abbreviation(candidate):
    last_word = candidate.rsplit(None, 1)[-1].lower()
    if last_word in _ABBREVIATIONS:
        return True
    # Initials like "J." or "A."
    return len(last_word) == 2 and last_word.endswith(".") and last_word[0].isalpha()


def _split_long(sentence):
    if len(sentence.text) <= MAX_CHUNK:
        return [sentence]

    pieces = []
    current = ""
    for word in sentence.text.split():
        if current and len(current) + 1 + len(word) > MAX_CHUNK:
            pieces.append(current)
            current = word
        else:
            current = f"{current} {word}".strip()
    if current:
        pieces.append(current)

    # Map each piece proportionally onto the original span. The normalized
    # text no longer matches the original one-to-one, so this is approximate
    # for long chunks - good enough for a highlight.
    total = sum(len(piece) for piece in pieces) or 1
    span = sentence.end - sentence.start
    chunks = []
    offset = 0
    for piece in pieces:
        start = sentence.start + round(offset / total * span)
        offset += len(piece)
        end = sentence.start + round(offset / total * span)
        chunks.append(Sentence(piece, start, end))
    return chunks
