import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

// Every voice in voices-v1.0.bin, grouped by language prefix:
// af*/am* English (US), bf*/bm* English (UK), ef*/em* Spanish, ff*/fm*
// French, hf*/hm* Hindi, if*/im* Italian, jf*/jm* Japanese, pf*/pm*
// Portuguese, zf*/zm* Chinese.
const KOKORO_VOICES = [
    'af_alloy', 'af_aoede', 'af_bella', 'af_heart', 'af_jessica', 'af_kore',
    'af_nicole', 'af_nova', 'af_river', 'af_sarah', 'af_sky',
    'am_adam', 'am_echo', 'am_eric', 'am_fenrir', 'am_liam', 'am_michael',
    'am_onyx', 'am_puck', 'am_santa',
    'bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily',
    'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis',
    'ef_dora', 'em_alex', 'em_santa',
    'ff_siwis',
    'hf_alpha', 'hf_beta', 'hm_omega', 'hm_psi',
    'if_sara', 'im_nicola',
    'jf_alpha', 'jf_gongitsune', 'jf_nezumi', 'jf_tebukuro', 'jm_kumo',
    'pf_dora', 'pm_alex', 'pm_santa',
    'zf_xiaobei', 'zf_xiaoni', 'zf_xiaoxiao', 'zf_xiaoyi',
    'zm_yunjian', 'zm_yunxi', 'zm_yunxia', 'zm_yunyang',
];

const KOKORO_LANGUAGES = [
    'en-us', 'en-gb', 'es', 'fr-fr', 'hi', 'it', 'pt-br', 'ja', 'zh',
];

const CUSTOM_PRESET = 'Custom';

const INSTRUCTION_PRESETS = [
    'Speak slowly and clearly, in a calm and warm tone.',
    'Read at a gentle pace, pausing naturally between sentences.',
    'Warm and reassuring, like reading to a friend.',
    'Bright and energetic, with a lively rhythm.',
];

export default class ConchPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage();
        window.add(page);

        this._buildShortcutGroup(page, settings);
        this._buildAppearanceGroup(page, settings);
        this._kokoroGroup = this._buildKokoroGroup(page, settings);
        this._breezeGroup = this._buildBreezeGroup(page, settings, window);

        this._syncEngine(settings);
        settings.connect('changed::engine', () => this._syncEngine(settings));

        window.search_enabled = false;
    }

    _syncEngine(settings) {
        const engine = settings.get_string('engine');
        this._kokoroGroup.visible = engine === 'kokoro';
        this._breezeGroup.visible = engine === 'breeze';
    }

    _buildShortcutGroup(page, settings) {
        const group = new Adw.PreferencesGroup({title: 'Reading'});
        page.add(group);

        const shortcutRow = new Adw.EntryRow({title: 'Read shortcut'});
        shortcutRow.text = settings.get_strv('toggle-read')[0] ?? '';
        shortcutRow.connect('notify::text', () => {
            const text = shortcutRow.text.trim();
            if (text)
                settings.set_strv('toggle-read', [text]);
        });
        group.add(shortcutRow);

        group.add(this._hint(
            'Accelerator format, e.g. <Super>r or <Super><Alt>r. ' +
            'Changes apply to new keybindings after the extension reloads.'));
    }

    _buildAppearanceGroup(page, settings) {
        const group = new Adw.PreferencesGroup({title: 'Overlay appearance'});
        page.add(group);

        const fontSizeAdjustment = new Gtk.Adjustment({
            lower: 10,
            upper: 40,
            step_increment: 1,
        });
        const fontSizeRow = new Adw.SpinRow({
            title: 'Font size',
            digits: 0,
            adjustment: fontSizeAdjustment,
        });
        settings.bind('font-size', fontSizeAdjustment, 'value',
            Gio.SettingsBindFlags.DEFAULT);
        group.add(fontSizeRow);

        const opacityAdjustment = new Gtk.Adjustment({
            lower: 0.3,
            upper: 1.0,
            step_increment: 0.05,
        });
        const opacityRow = new Adw.SpinRow({
            title: 'Opacity',
            digits: 2,
            adjustment: opacityAdjustment,
        });
        settings.bind('opacity', opacityAdjustment, 'value',
            Gio.SettingsBindFlags.DEFAULT);
        group.add(opacityRow);

        const fonts = ['system', 'opendyslexic'];
        const fontRow = new Adw.ComboRow({
            title: 'Font',
            model: Gtk.StringList.new(['System', 'OpenDyslexic']),
        });
        fontRow.selected = Math.max(0,
            fonts.indexOf(settings.get_string('font')));
        fontRow.connect('notify::selected', () => {
            settings.set_string('font', fonts[fontRow.selected]);
        });
        group.add(fontRow);

        group.add(this._hint(
            'OpenDyslexic is only used if the font is installed on the system.'));
    }

    _buildKokoroGroup(page, settings) {
        const group = new Adw.PreferencesGroup({title: 'Kokoro voice'});
        page.add(group);

        const voiceRow = new Adw.ComboRow({
            title: 'Voice',
            model: Gtk.StringList.new(KOKORO_VOICES),
        });
        voiceRow.selected = Math.max(0,
            KOKORO_VOICES.indexOf(settings.get_string('kokoro-voice')));
        voiceRow.connect('notify::selected', () => {
            settings.set_string('kokoro-voice', KOKORO_VOICES[voiceRow.selected]);
        });
        group.add(voiceRow);

        const languageRow = new Adw.ComboRow({
            title: 'Language',
            model: Gtk.StringList.new(KOKORO_LANGUAGES),
        });
        languageRow.selected = Math.max(0,
            KOKORO_LANGUAGES.indexOf(settings.get_string('kokoro-lang')));
        languageRow.connect('notify::selected', () => {
            settings.set_string('kokoro-lang',
                KOKORO_LANGUAGES[languageRow.selected]);
        });
        group.add(languageRow);

        const speedAdjustment = new Gtk.Adjustment({
            lower: 0.5,
            upper: 2.0,
            step_increment: 0.05,
            page_increment: 0.1,
        });
        const speedRow = new Adw.SpinRow({
            title: 'Speed',
            digits: 2,
            adjustment: speedAdjustment,
        });
        settings.bind('kokoro-speed', speedAdjustment, 'value',
            Gio.SettingsBindFlags.DEFAULT);
        group.add(speedRow);

        group.add(this._hint(
            'A voice sounds best speaking text in its own language, ' +
            'so match the language to the voice.'));
        return group;
    }

    _buildBreezeGroup(page, settings, window) {
        const group = new Adw.PreferencesGroup({
            title: 'Breeze TTS 2',
            description: 'Needs a local Breeze inference server and a CUDA GPU.',
        });
        page.add(group);

        const urlRow = new Adw.EntryRow({title: 'Server URL'});
        urlRow.text = settings.get_string('breeze-url');
        urlRow.connect('notify::text', () => {
            const text = urlRow.text.trim();
            if (text)
                settings.set_string('breeze-url', text);
        });
        group.add(urlRow);

        const presetRow = new Adw.ComboRow({
            title: 'Instruction preset',
            model: Gtk.StringList.new([CUSTOM_PRESET, ...INSTRUCTION_PRESETS]),
        });
        const instructionRow = new Adw.EntryRow({title: 'Instruction'});
        instructionRow.text = settings.get_string('breeze-instruction');
        instructionRow.connect('notify::text', () => {
            settings.set_string('breeze-instruction', instructionRow.text);
        });
        const presetIndex = INSTRUCTION_PRESETS.indexOf(
            settings.get_string('breeze-instruction'));
        presetRow.selected = presetIndex >= 0 ? presetIndex + 1 : 0;
        presetRow.connect('notify::selected', () => {
            if (presetRow.selected === 0)
                return;
            instructionRow.text = INSTRUCTION_PRESETS[presetRow.selected - 1];
        });
        group.add(presetRow);
        group.add(instructionRow);

        const cfgAdjustment = new Gtk.Adjustment({
            lower: 1.0,
            upper: 10.0,
            step_increment: 0.5,
            page_increment: 1.0,
        });
        const cfgRow = new Adw.SpinRow({
            title: 'Instruction strength',
            subtitle: 'Higher follows the instruction more closely',
            digits: 1,
            adjustment: cfgAdjustment,
        });
        settings.bind('breeze-cfg-scale', cfgAdjustment, 'value',
            Gio.SettingsBindFlags.DEFAULT);
        group.add(cfgRow);

        const seedAdjustment = new Gtk.Adjustment({
            lower: 0,
            upper: 2147483647,
            step_increment: 1,
        });
        const seedRow = new Adw.SpinRow({
            title: 'Seed',
            digits: 0,
            adjustment: seedAdjustment,
        });
        seedAdjustment.set_value(settings.get_int('breeze-seed'));
        seedAdjustment.connect('value-changed', () => {
            settings.set_int('breeze-seed', Math.round(seedAdjustment.value));
        });
        group.add(seedRow);

        const refRow = new Adw.ActionRow({
            title: 'Reference audio',
            subtitle: settings.get_string('breeze-ref-audio') || 'None',
        });
        const openButton = new Gtk.Button({
            icon_name: 'document-open-symbolic',
            valign: Gtk.Align.CENTER,
            has_frame: false,
        });
        openButton.connect('clicked', () => {
            const dialog = new Gtk.FileDialog({
                title: 'Choose reference audio',
            });
            const filter = new Gtk.FileFilter();
            filter.set_name('Audio files');
            filter.add_mime_type('audio/*');
            const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
            filters.append(filter);
            dialog.set_filters(filters);
            dialog.set_default_filter(filter);
            dialog.open(window, null, (dialogObject, result) => {
                let file;
                try {
                    file = dialogObject.open_finish(result);
                } catch (e) {
                    return; // dismissed
                }
                if (!file)
                    return;
                const path = file.get_path();
                settings.set_string('breeze-ref-audio', path);
                refRow.subtitle = path;
            });
        });
        refRow.add_suffix(openButton);
        refRow.activatable_widget = openButton;
        group.add(refRow);

        const refTextRow = new Adw.EntryRow({
            title: 'Reference transcript',
        });
        refTextRow.text = settings.get_string('breeze-ref-text');
        refTextRow.connect('notify::text', () => {
            settings.set_string('breeze-ref-text', refTextRow.text);
        });
        group.add(refTextRow);

        group.add(this._hint(
            'Cloning needs both the reference audio and its exact transcript. ' +
            'Leave both empty to use voice design from the instruction alone.'));
        return group;
    }

    _hint(text) {
        const label = new Gtk.Label({
            label: text,
            wrap: true,
            xalign: 0,
        });
        label.add_css_class('dim-label');
        return label;
    }
}
