"""Tests for sentence chunking and spans."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sentence import MAX_CHUNK, split_sentences  # noqa: E402


def texts(value):
    return [sentence.text for sentence in split_sentences(value)]


class SplitSentencesTest(unittest.TestCase):
    def test_empty(self):
        self.assertEqual(split_sentences(""), [])
        self.assertEqual(split_sentences("   \n  "), [])

    def test_single_sentence(self):
        self.assertEqual(texts("Hello world."), ["Hello world."])

    def test_multiple_sentences(self):
        self.assertEqual(
            texts("First one. Second one! Third?"),
            ["First one.", "Second one!", "Third?"])

    def test_abbreviations_do_not_split(self):
        self.assertEqual(
            texts("Dr. Smith went home. Then he slept."),
            ["Dr. Smith went home.", "Then he slept."])

    def test_initials_do_not_split(self):
        self.assertEqual(
            texts("J. Smith wrote it. It was good."),
            ["J. Smith wrote it.", "It was good."])

    def test_whitespace_is_collapsed(self):
        self.assertEqual(
            texts("Line one\nline  two.\tNext."),
            ["Line one line two.", "Next."])

    def test_long_sentences_are_split(self):
        text = "word " * 200 + "end."
        chunks = split_sentences(text)
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(len(chunk.text) <= MAX_CHUNK for chunk in chunks))
        self.assertEqual(" ".join(c.text for c in chunks), " ".join(text.split()))

    def test_spans_point_at_original_text(self):
        text = "  First one. Second one! Third?"
        for sentence in split_sentences(text):
            self.assertEqual(text[sentence.start:sentence.end],
                             sentence.text)

    def test_spans_on_multiline_text(self):
        text = "Line one\nline  two.\tNext."
        sentences = split_sentences(text)
        self.assertEqual(text[sentences[0].start:sentences[0].end],
                         "Line one\nline  two.")
        self.assertEqual(text[sentences[1].start:sentences[1].end], "Next.")

    def test_spans_cover_long_chunks(self):
        text = "word " * 200 + "end."
        previous_end = 0
        for sentence in split_sentences(text):
            self.assertGreaterEqual(sentence.start, previous_end)
            self.assertLessEqual(sentence.end, len(text))
            previous_end = sentence.end


if __name__ == "__main__":
    unittest.main()
