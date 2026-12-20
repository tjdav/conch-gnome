"""Tests for sentence chunking."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sentence import MAX_CHUNK, split_sentences  # noqa: E402


class SplitSentencesTest(unittest.TestCase):
    def test_empty(self):
        self.assertEqual(split_sentences(""), [])
        self.assertEqual(split_sentences("   \n  "), [])

    def test_single_sentence(self):
        self.assertEqual(split_sentences("Hello world."), ["Hello world."])

    def test_multiple_sentences(self):
        self.assertEqual(
            split_sentences("First one. Second one! Third?"),
            ["First one.", "Second one!", "Third?"])

    def test_abbreviations_do_not_split(self):
        self.assertEqual(
            split_sentences("Dr. Smith went home. Then he slept."),
            ["Dr. Smith went home.", "Then he slept."])

    def test_initials_do_not_split(self):
        self.assertEqual(
            split_sentences("J. Smith wrote it. It was good."),
            ["J. Smith wrote it.", "It was good."])

    def test_whitespace_is_collapsed(self):
        self.assertEqual(
            split_sentences("Line one\nline  two.\tNext."),
            ["Line one line two.", "Next."])

    def test_long_sentences_are_split(self):
        text = "word " * 200 + "end."
        chunks = split_sentences(text)
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(len(chunk) <= MAX_CHUNK for chunk in chunks))
        self.assertEqual(" ".join(chunks), " ".join(text.split()))


if __name__ == "__main__":
    unittest.main()
