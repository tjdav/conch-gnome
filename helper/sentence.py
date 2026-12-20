"""Split text into speakable chunks."""

import re

# Sentence ends followed by whitespace.
_SENTENCE_END = re.compile(r"(?<=[.!?\u2026])\s+")

# Words that end with a dot but do not end a sentence.
_ABBREVIATIONS = {
    "mr.", "mrs.", "ms.", "dr.", "prof.", "sr.", "jr.", "st.", "vs.",
    "etc.", "e.g.", "i.e.", "a.m.", "p.m.", "cf.", "ca.", "no.",
}

# Kokoro handles short inputs best; longer ones are split again.
MAX_CHUNK = 280


def split_sentences(text):
    """Return a list of chunks, each short enough to synthesize in one go."""
    text = " ".join(text.split())
    if not text:
        return []

    sentences = []
    start = 0
    for match in _SENTENCE_END.finditer(text):
        candidate = text[start:match.start()].strip()
        if not candidate:
            continue
        if _ends_with_abbreviation(candidate):
            continue
        sentences.append(candidate)
        start = match.end()

    tail = text[start:].strip()
    if tail:
        sentences.append(tail)

    chunks = []
    for sentence in sentences:
        chunks.extend(_split_long(sentence))
    return chunks


def _ends_with_abbreviation(candidate):
    last_word = candidate.rsplit(None, 1)[-1].lower()
    if last_word in _ABBREVIATIONS:
        return True
    # Initials like "J." or "A."
    return len(last_word) == 2 and last_word.endswith(".") and last_word[0].isalpha()


def _split_long(sentence):
    if len(sentence) <= MAX_CHUNK:
        return [sentence]

    chunks = []
    current = ""
    for word in sentence.split():
        if current and len(current) + 1 + len(word) > MAX_CHUNK:
            chunks.append(current)
            current = word
        else:
            current = f"{current} {word}".strip()
    if current:
        chunks.append(current)
    return chunks
