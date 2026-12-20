# Conch

Local, natural-voice read-aloud for GNOME, with a floating highlight overlay.
Made for people who struggle with long or dense text.

Select any text anywhere, press **Super+R**, and Conch reads it out loud in a
natural voice while a small picture-in-picture panel shows the text and
tracks what is being spoken. The panel can be dragged anywhere.

Everything runs on your machine. No cloud services.

## Status

**M1 (voice):** the extension reads the selection (PRIMARY -> CLIPBOARD) and
the `conchd` helper speaks it sentence by sentence, played through GStreamer.
Kokoro runs locally on the CPU; Breeze TTS 2 is an optional engine behind the
same interface. Overlay controls: pause/resume, stop, next.

Next: **M2** - karaoke highlight, appearance settings, audio cache.

## Voice engines

- **Kokoro** (default): local ONNX voice on the CPU, ~120 MB of model files,
  no server. Configurable voice, language and speed.
- **Breeze TTS 2** (optional): higher quality, needs a CUDA GPU and a running
  local Breeze inference server. Configurable instruction (with presets),
  instruction strength, seed, and voice cloning from reference audio plus its
  transcript. Conch talks to it over its streaming API
  (`POST /v1/audio/speech`, raw s16le PCM). Start the server per the
  [breeze-tts](https://github.com/breezeblue-ai/breeze-tts) instructions, then
  pick "Breeze TTS 2" in Conch's preferences. Note: Breeze's weights are
  research/non-commercial only, and its API has no speed control.

## Requirements

- GNOME Shell 45-50 (developed and tested on 50, Wayland)
- Python 3.10+ with PyGObject (system package) for the helper

## Setup

```sh
make install       # compile schemas and symlink the extension into place
make helper-venv   # python dependencies for the helper (uses system PyGObject)
make models        # download the Kokoro voice (~120 MB) into ~/.local/share/conch/
make configure     # point the extension at ./helper/conchd (dconf)
make enable        # after a shell restart has picked the extension up
```

On Wayland a new extension is only loaded after logging out and back in.
The overlay's controls and shortcut are then live immediately.

## Layout

```
extension/            GNOME Shell extension (GJS, ESM)
  extension.js        entry point: keybinding, wiring
  selection.js        PRIMARY -> CLIPBOARD selection capture
  overlay.js          draggable always-on-top PIP panel
  reader.js           conchd subprocess + JSON-lines protocol
  prefs.js            preferences UI
  schemas/            gsettings schema
helper/               conchd: local text-to-speech and playback
  main.py             protocol loop, sentence queue
  player.py           GStreamer playback with pause/resume/skip
  sentence.py         text chunking
  tts/                provider interface + Kokoro provider
  tests/              unit tests
```

## Development

- `make nested-shell` - a GNOME Shell in a window (`--devkit`) for iterating without logging out
- `helper/.venv/bin/python -m unittest discover -s helper/tests -v` - helper tests
- `{ echo '{"cmd":"speak","text":"Hello."}'; sleep 3; } | helper/conchd --stub --silent` -
  exercise the protocol without playing sound
- The extension in this project is also load-tested in a headless GNOME Shell:
  `timeout 20s dbus-run-session -- gnome-shell --headless --wayland --no-x11`

## Roadmap

- M0 skeleton
- M1 voice: Kokoro ONNX + GStreamer playback + sentence streaming
- M2 comprehension UI: karaoke highlight, appearance settings, cache
- M3 settings panel
- Post-v1: word timings, local LLM simplify, OCR (Myna), more languages

## License

GPL-2.0-or-later.
