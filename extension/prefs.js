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
