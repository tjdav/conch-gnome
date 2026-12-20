import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {ConchOverlay} from './overlay.js';
import {ConchReader} from './reader.js';
import {readSelection} from './selection.js';

const TOGGLE_KEY = 'toggle-read';
const STOP_KEY = 'stop-read';

export default class ConchExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._stopBound = false;

        this._overlay = new ConchOverlay(this._settings);
        this._overlay.connect('closed', () => this._hideReading());
        this._overlay.connect('control',
            (_overlay, action) => this._onControl(action));
        this._overlay.connect('jump',
            (_overlay, index) => this._reader.send({cmd: 'jump', index}));

        this._reader = new ConchReader(this._settings);
        this._reader.listen(event => this._onReaderEvent(event));

        Main.wm.addKeybinding(TOGGLE_KEY, this._settings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.ALL,
            () => this._toggleReading());
    }

    disable() {
        Main.wm.removeKeybinding(TOGGLE_KEY);
        this._removeStopKeybinding();

        this._reader.destroy();
        this._reader = null;

        this._overlay.destroy();
        this._overlay = null;
        this._settings = null;
    }

    async _toggleReading() {
        if (this._overlay.visible) {
            this._hideReading();
            return;
        }

        let text;
        try {
            text = await readSelection();
        } catch (e) {
            console.error('Conch: could not read the selection', e);
            if (this._overlay)
                this._overlay.showNotice('Could not read the selection.');
            return;
        }
        if (!this._overlay)
            return; // disabled while we were waiting on the clipboard

        if (!text.trim()) {
            this._overlay.showNotice('Nothing to read. Select some text first.');
            this._addStopKeybinding();
            return;
        }

        this._overlay.showReading(text);
        this._reader.send({
            cmd: 'speak',
            text,
            engine: this._settings.get_string('engine'),
            params: this._engineParams(),
        });
        this._addStopKeybinding();
    }

    _engineParams() {
        if (this._settings.get_string('engine') === 'breeze') {
            return {
                url: this._settings.get_string('breeze-url'),
                instruction: this._settings.get_string('breeze-instruction'),
                cfg_scale: this._settings.get_double('breeze-cfg-scale'),
                seed: this._settings.get_int('breeze-seed'),
                ref_audio: this._settings.get_string('breeze-ref-audio'),
                ref_text: this._settings.get_string('breeze-ref-text'),
            };
        }

        return {
            voice: this._settings.get_string('kokoro-voice'),
            speed: this._settings.get_double('kokoro-speed'),
            lang: this._settings.get_string('kokoro-lang'),
        };
    }

    _onControl(action) {
        this._reader.send({cmd: action});
        if (action === 'stop')
            this._hideReading();
    }

    _onReaderEvent(event) {
        if (!this._overlay)
            return;

        switch (event.event) {
        case 'started':
            this._overlay.setProgress(event.index, event.total);
            break;
        case 'speaking':
            this._overlay.setProgress(event.index, event.total);
            this._overlay.setSpeaking(event.text, event.start, event.end,
                event.duration_ms);
            break;
        case 'sentences':
            this._overlay.setSentences(event.items);
            break;
        case 'finished':
            this._hideReading();
            break;
        case 'error':
            this._overlay.showNotice(event.message ?? 'Something went wrong.');
            break;
        }
    }

    _hideReading() {
        this._overlay.hide();
        this._reader.send({cmd: 'stop'});
        this._removeStopKeybinding();
    }

    _addStopKeybinding() {
        if (this._stopBound)
            return;

        Main.wm.addKeybinding(STOP_KEY, this._settings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.ALL,
            () => this._hideReading());
        this._stopBound = true;
    }

    _removeStopKeybinding() {
        if (!this._stopBound)
            return;

        Main.wm.removeKeybinding(STOP_KEY);
        this._stopBound = false;
    }
}
