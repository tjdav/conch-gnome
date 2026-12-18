# Conch

Local, natural-voice read-aloud for GNOME, with a floating highlight overlay.
Made for people who struggle with long or dense text.

Select any text anywhere, press **Super+R**, and Conch reads it out loud in a
natural voice while a small picture-in-picture panel shows the text and
highlights what is being spoken. Drag the panel anywhere.

Everything runs on your machine. No cloud services.

## Status

**M0 (skeleton):** extension loads, shortcut fires, selection is captured,
overlay displays the text.

Next: **M1** - local voice (Kokoro ONNX) plus playback through the `conchd`
helper.

## Requirements

- GNOME Shell 45-50 (developed and tested on 50, Wayland)
- M1+: Python 3.10+ and the Kokoro ONNX model (downloaded on first run)

## Development install

```sh
make install     # compiles schemas and symlinks the extension into place
# restart the shell (log out/in on Wayland) so it is picked up, then:
make enable
```

`make uninstall` removes the symlink. `make nested-shell` starts a nested GNOME
Shell session for testing without logging out - but nested sessions need the
extension copied in before the nested shell starts.

## Layout

```
extension/            GNOME Shell extension (GJS, ESM)
  extension.js        entry point: keybinding, wiring
  selection.js        PRIMARY -> CLIPBOARD selection capture
  overlay.js          draggable always-on-top PIP panel
  prefs.js            preferences UI
  schemas/            gsettings schema
helper/               conchd: text-to-speech + playback (arrives in M1)
```

## Roadmap

- M0 skeleton
- M1 voice: Kokoro ONNX + GStreamer playback + sentence streaming
- M2 comprehension UI: karaoke highlight, appearance settings, cache
- M3 settings panel
- Post-v1: word timings, local LLM simplify, OCR (Myna), more languages

## License

GPL-2.0-or-later.
