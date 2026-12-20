"""GStreamer audio playback with pause/resume/skip support."""

import threading

import gi

gi.require_version("Gst", "1.0")
from gi.repository import GLib, Gst

Gst.init(None)

POLL_MS = 50


class Player:
    """Plays one file at a time; control methods are safe from other threads."""

    def __init__(self, silent=False):
        self._player = Gst.ElementFactory.make("playbin", "conch-player")
        if self._player is None:
            raise RuntimeError("GStreamer playbin is not available")
        if silent:
            sink = Gst.ElementFactory.make("fakesink", None)
            # Keep real-time pacing so control commands can be tested.
            sink.set_property("sync", True)
            self._player.set_property("audio-sink", sink)
        self._bus = self._player.get_bus()
        self._lock = threading.Lock()
        self._paused = False
        self._stop = False
        self._skip = False

    # Control methods, callable from any thread.

    def pause(self):
        self._paused = True

    def resume(self):
        self._paused = False

    def request_stop(self):
        self._stop = True

    def request_skip(self):
        self._skip = True

    def reset(self):
        self._paused = False
        self._stop = False
        self._skip = False

    def play(self, path):
        """Play a file, blocking until it ends or a request interrupts it.

        Returns "ended", "stopped" or "skipped".
        """
        with self._lock:
            if self._skip:
                self._skip = False
                return "skipped"
            if self._stop:
                self._stop = False
                return "stopped"

            self._player.set_state(Gst.State.NULL)
            self._player.set_property("uri", GLib.filename_to_uri(path, None))
            self._player.set_state(Gst.State.PLAYING)
            state = Gst.State.PLAYING

            while True:
                if self._stop:
                    self._stop = False
                    self._player.set_state(Gst.State.NULL)
                    return "stopped"
                if self._skip:
                    self._skip = False
                    self._player.set_state(Gst.State.NULL)
                    return "skipped"

                if self._paused and state == Gst.State.PLAYING:
                    self._player.set_state(Gst.State.PAUSED)
                    state = Gst.State.PAUSED
                elif not self._paused and state == Gst.State.PAUSED:
                    self._player.set_state(Gst.State.PLAYING)
                    state = Gst.State.PLAYING

                message = self._bus.timed_pop_filtered(
                    POLL_MS * Gst.MSECOND,
                    Gst.MessageType.EOS | Gst.MessageType.ERROR)
                if message is None:
                    continue

                self._player.set_state(Gst.State.NULL)
                if message.type == Gst.MessageType.ERROR:
                    error, _debug = message.parse_error()
                    raise RuntimeError(f"audio playback failed: {error.message}")
                return "ended"

    def close(self):
        self._player.set_state(Gst.State.NULL)
