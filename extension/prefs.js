import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class ConchPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage();
        window.add(page);

        const group = new Adw.PreferencesGroup({
            title: 'Reading',
        });
        page.add(group);

        const shortcutRow = new Adw.EntryRow({
            title: 'Read shortcut',
        });
        shortcutRow.text = settings.get_strv('toggle-read')[0] ?? '';
        shortcutRow.connect('notify::text', () => {
            const text = shortcutRow.text.trim();
            if (text)
                settings.set_strv('toggle-read', [text]);
        });
        group.add(shortcutRow);

        const engines = ['kokoro', 'breeze'];
        const engineRow = new Adw.ComboRow({
            title: 'Voice engine',
            subtitle: 'Breeze needs a local Breeze TTS 2 server running',
            model: Gtk.StringList.new([
                'Kokoro (local, CPU)',
                'Breeze TTS 2 (GPU server)',
            ]),
        });
        engineRow.selected = Math.max(0, engines.indexOf(settings.get_string('engine')));
        engineRow.connect('notify::selected', () => {
            settings.set_string('engine', engines[engineRow.selected]);
        });
        group.add(engineRow);

        const breezeRow = new Adw.EntryRow({
            title: 'Breeze server URL',
        });
        breezeRow.text = settings.get_string('breeze-url');
        breezeRow.connect('notify::text', () => {
            const text = breezeRow.text.trim();
            if (text)
                settings.set_string('breeze-url', text);
        });
        group.add(breezeRow);

        const hint = new Gtk.Label({
            label: 'Accelerator format, e.g. <Super>r or <Super><Alt>r. ' +
                'Changes apply to new keybindings after the extension reloads.',
            wrap: true,
            xalign: 0,
        });
        hint.add_css_class('dim-label');
        group.add(hint);

        window.search_enabled = false;
    }
}
