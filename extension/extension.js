import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {ConchOverlay} from './overlay.js';
import {readSelection} from './selection.js';

const TOGGLE_KEY = 'toggle-read';
const STOP_KEY = 'stop-read';

export default class ConchExtension extends Extension {
    enable() {
        console.log('Conch: enabled (M0.2)');
        this._settings = this.getSettings();
        this._stopBound = false;

        this._overlay = new ConchOverlay(this._settings);
        this._overlay.connect('closed', () => this._hideReading());

        Main.wm.addKeybinding(TOGGLE_KEY, this._settings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.ALL,
            () => this._toggleReading());
    }

    disable() {
        Main.wm.removeKeybinding(TOGGLE_KEY);
        this._removeStopKeybinding();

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

        this._overlay.showText(text);
        this._addStopKeybinding();
    }

    _hideReading() {
        this._overlay.hide();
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
