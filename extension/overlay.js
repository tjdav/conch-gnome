import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MARGIN = 24;
const MAX_WIDTH = 560;
const MAX_HEIGHT_RATIO = 0.4;
const NOTICE_TIMEOUT_SECONDS = 3;
const KARAOKE_INTERVAL_MS = 50;

const SENTENCE_COLOR = '#ffd76e';
const WORD_BACKGROUND = '#4a6fa5';

/**
 * Floating picture-in-picture panel that shows the text being read,
 * highlighting the current sentence and word.
 *
 * It lives in the shell's chrome layer, so it floats above every window on
 * every workspace, and it can be dragged anywhere.
 */
export const ConchOverlay = GObject.registerClass({
    Signals: {
        'closed': {},
        'control': {param_types: [GObject.TYPE_STRING]},
        'jump': {param_types: [GObject.TYPE_INT]},
    },
}, class ConchOverlay extends St.BoxLayout {
    _init(settings) {
        super._init({
            vertical: true,
            style_class: 'conch-overlay',
            reactive: true,
            visible: false,
        });

        this._settings = settings;
        this._width = MAX_WIDTH;
        this._noticeTimeout = 0;

        // Reading / karaoke state.
        this._fullText = '';
        this._sentenceSpans = [];
        this._sentenceSpan = null;
        this._wordSpan = null;
        this._karaokeId = 0;
        this._karaokeWords = [];
        this._karaokeStart = 0;
        this._karaokeDuration = 0;
        this._karaokeWord = -1;
        this._karaokePausedTotal = 0;
        this._karaokePauseStart = 0;

        this._header = new St.BoxLayout({
            style_class: 'conch-header',
            x_expand: true,
            reactive: true,
        });
        this.add_child(this._header);

        this._title = new St.Label({
            text: 'Conch',
            style_class: 'conch-title',
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        this._header.add_child(this._title);

        this._progressLabel = new St.Label({
            style_class: 'conch-progress',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._header.add_child(this._progressLabel);

        this._paused = false;
        let button;
        [button, this._pauseIcon] = this._makeButton(
            'media-playback-pause-symbolic', () => this._togglePause());
        this._header.add_child(button);

        [button] = this._makeButton(
            'media-playback-stop-symbolic', () => this.emit('control', 'stop'));
        this._header.add_child(button);

        [button] = this._makeButton(
            'media-skip-forward-symbolic', () => this.emit('control', 'next'));
        this._header.add_child(button);

        [button] = this._makeButton(
            'view-refresh-symbolic', () => this.emit('control', 'repeat'));
        this._header.add_child(button);

        this._closeButton = new St.Button({
            style_class: 'conch-button',
            can_focus: false,
            reactive: true,
            track_hover: true,
            child: new St.Icon({
                icon_name: 'window-close-symbolic',
                icon_size: 16,
            }),
        });
        this._closeButton.connect('clicked', () => this.emit('closed'));
        this._header.add_child(this._closeButton);

        this._label = new St.Label({
            style_class: 'conch-text',
            x_expand: true,
        });
        this._label.clutter_text.line_wrap = true;
        this._label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        this._label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;

        // Click a sentence to jump there.
        this._label.reactive = true;
        this._label.connect('button-release-event', (_actor, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY ||
                !this._sentenceSpans.length)
                return Clutter.EVENT_PROPAGATE;

            const [stageX, stageY] = event.get_coords();
            const [ok, x, y] = this._label.transform_stage_point(stageX, stageY);
            if (!ok)
                return Clutter.EVENT_PROPAGATE;

            const position = this._label.clutter_text.coords_to_position(x, y);
            const sentence = this._sentenceAt(position);
            if (sentence === null)
                return Clutter.EVENT_PROPAGATE;

            this._resetPause();
            this.emit('jump', sentence);
            return Clutter.EVENT_STOP;
        });

        this._scroll = new St.ScrollView({
            style_class: 'conch-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            x_expand: true,
            reactive: true,
        });
        // In St 18 (GNOME 50) ScrollView only accepts StScrollable children,
        // and St.Label is not one - St.BoxLayout is.
        this._scrollContent = new St.BoxLayout({
            vertical: true,
            x_expand: true,
        });
        this._scrollContent.add_child(this._label);
        this._scroll.set_child(this._scrollContent);
        this.add_child(this._scroll);

        // Drag the panel by its header. Clutter 18 (GNOME 50) removed
        // DragAction, so pointer events are handled directly. The header
        // grabs the pointer on press, so motion keeps arriving even when
        // the pointer leaves the actor.
        //
        // Returning EVENT_STOP here makes Clutter cancel every action in the
        // event chain - including the St.Button's internal ClickGesture - so
        // presses that land on a button must be left alone.
        this._dragOffset = null;
        this._header.connect('button-press-event', (_actor, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            if (this._pressedOnButton(event))
                return Clutter.EVENT_PROPAGATE;

            const [stageX, stageY] = event.get_coords();
            const [actorX, actorY] = this.get_position();
            this._dragOffset = [stageX - actorX, stageY - actorY];
            return Clutter.EVENT_STOP;
        });
        this._header.connect('motion-event', (_actor, event) => {
            if (!this._dragOffset)
                return Clutter.EVENT_PROPAGATE;

            const [stageX, stageY] = event.get_coords();
            this.set_position(
                stageX - this._dragOffset[0],
                stageY - this._dragOffset[1]);
            return Clutter.EVENT_STOP;
        });
        this._header.connect('button-release-event', () => {
            if (!this._dragOffset)
                return Clutter.EVENT_PROPAGATE;

            this._dragOffset = null;
            this._clampToCurrentMonitor();
            this._savePosition();
            return Clutter.EVENT_STOP;
        });

        Main.layoutManager.addChrome(this, {
            affectsStruts: false,
            trackFullscreen: false,
        });

        this._settings.connectObject(
            'changed::font-size', () => this._applyAppearance(),
            'changed::opacity', () => this._applyAppearance(),
            'changed::font', () => this._applyAppearance(),
            this);
        this._applyAppearance();
    }

    showText(text) {
        this._cancelNoticeTimeout();
        this._cancelKaraoke();
        this._fullText = '';
        this._setWidthForMonitor();
        this._label.set_text(text);
        this._resizeContent();
        this._place();
        this.show();
    }

    showReading(text) {
        this._paused = false;
        this._pauseIcon.icon_name = 'media-playback-pause-symbolic';
        this._progressLabel.set_text('');
        this._cancelNoticeTimeout();
        this._cancelKaraoke();
        this._fullText = text;
        this._setWidthForMonitor();
        this._renderReading();
        this._resizeContent();
        this._place();
        this.show();
    }

    showNotice(message) {
        this._cancelNoticeTimeout();
        this._cancelKaraoke();
        this._fullText = '';
        this._setWidthForMonitor();
        this._label.set_text(message);
        this._resizeContent();
        this._place();
        this.show();

        this._noticeTimeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
            NOTICE_TIMEOUT_SECONDS, () => {
                this._noticeTimeout = 0;
                this.emit('closed');
                return GLib.SOURCE_REMOVE;
            });
    }

    setProgress(index, total) {
        this._progressLabel.set_text(`${index + 1} / ${total}`);
    }

    /** The sentences of the current text, with spans into it. */
    setSentences(items) {
        this._sentenceSpans = items ?? [];
    }

    /**
     * A sentence started playing: highlight it and karaoke through its
     * words, estimated from the audio duration.
     */
    setSpeaking(text, start, end, durationMs) {
        this._sentenceSpan = {start, end};
        this._wordSpan = null;
        this._karaokeWord = -1;
        this._karaokeWords = this._wordSchedule(text, durationMs);
        this._karaokeDuration = durationMs;
        this._karaokeStart = GLib.get_monotonic_time() / 1000;
        this._karaokePausedTotal = 0;
        this._karaokePauseStart = 0;

        this._cancelKaraokeTimeout();
        this._karaokeId = GLib.timeout_add(GLib.PRIORITY_DEFAULT,
            KARAOKE_INTERVAL_MS, () => this._tickKaraoke());

        this._renderReading();
        this._scrollToSentence();
    }

    hide() {
        this._cancelNoticeTimeout();
        this._cancelKaraoke();
        super.hide();
    }

    _pressedOnButton(event) {
        let actor = global.stage.get_event_actor(event);
        while (actor && actor !== this._header) {
            if (actor instanceof St.Button)
                return true;
            actor = actor.get_parent();
        }
        return false;
    }

    _makeButton(iconName, callback) {
        const icon = new St.Icon({icon_name: iconName, icon_size: 16});
        const button = new St.Button({
            style_class: 'conch-button',
            can_focus: false,
            reactive: true,
            track_hover: true,
            child: icon,
        });
        button.connect('clicked', callback);
        return [button, icon];
    }

    _togglePause() {
        this._paused = !this._paused;
        const now = GLib.get_monotonic_time() / 1000;
        if (this._paused) {
            this._karaokePauseStart = now;
        } else if (this._karaokePauseStart) {
            this._karaokePausedTotal += now - this._karaokePauseStart;
            this._karaokePauseStart = 0;
        }

        this._pauseIcon.icon_name = this._paused
            ? 'media-playback-start-symbolic'
            : 'media-playback-pause-symbolic';
        this.emit('control', this._paused ? 'pause' : 'resume');
    }

    _resetPause() {
        this._paused = false;
        this._pauseIcon.icon_name = 'media-playback-pause-symbolic';
        this._karaokePauseStart = 0;
    }

    _sentenceAt(position) {
        for (const item of this._sentenceSpans) {
            if (position <= item.end)
                return item.index;
        }
        return this._sentenceSpans.length
            ? this._sentenceSpans[this._sentenceSpans.length - 1].index
            : null;
    }

    _elapsed() {
        const now = GLib.get_monotonic_time() / 1000;
        let paused = this._karaokePausedTotal;
        if (this._karaokePauseStart)
            paused += now - this._karaokePauseStart;
        return now - this._karaokeStart - paused;
    }

    _tickKaraoke() {
        const elapsed = this._elapsed();
        if (elapsed >= this._karaokeDuration) {
            this._karaokeId = 0;
            return GLib.SOURCE_REMOVE;
        }

        const index = this._karaokeWords.findIndex(
            word => elapsed >= word.start && elapsed < word.end);
        if (index !== this._karaokeWord) {
            this._karaokeWord = index;
            const word = this._karaokeWords[index];
            this._wordSpan = word
                ? {
                    start: this._sentenceSpan.start + word.charStart,
                    end: this._sentenceSpan.start + word.charEnd,
                }
                : null;
            this._renderReading();
        }
        return GLib.SOURCE_CONTINUE;
    }

    _wordSchedule(text, durationMs) {
        const words = [];
        const regex = /\S+/g;
        let match;
        while ((match = regex.exec(text)) !== null) {
            words.push({
                charStart: match.index,
                charEnd: match.index + match[0].length,
                weight: this._wordWeight(match[0]),
            });
        }

        const total = words.reduce((sum, word) => sum + word.weight, 0) || 1;
        let time = 0;
        return words.map(word => {
            const start = time;
            time += durationMs * word.weight / total;
            return {charStart: word.charStart, charEnd: word.charEnd, start, end: time};
        });
    }

    _wordWeight(word) {
        let weight = Math.max(1, word.length) + 1;
        if (/[,;:]$/.test(word))
            weight += 2;
        if (/[.!?]$/.test(word))
            weight += 3;
        return weight;
    }

    _renderReading() {
        if (!this._fullText) {
            this._label.set_text('');
            return;
        }

        // Open/close tags are applied in a fixed order so nesting stays
        // valid even when spans share a boundary: sentence opens before the
        // word, and the word closes before the sentence.
        const ops = [];
        if (this._sentenceSpan) {
            ops.push({
                pos: this._sentenceSpan.start,
                order: 1,
                tag: `<span foreground="${SENTENCE_COLOR}">`,
            });
            ops.push({pos: this._sentenceSpan.end, order: 4, tag: '</span>'});
        }
        if (this._wordSpan) {
            ops.push({
                pos: this._wordSpan.start,
                order: 2,
                tag: `<span background="${WORD_BACKGROUND}" foreground="#ffffff">`,
            });
            ops.push({pos: this._wordSpan.end, order: 3, tag: '</span>'});
        }
        ops.sort((a, b) => a.pos - b.pos || a.order - b.order);

        let markup = '';
        let cursor = 0;
        for (const op of ops) {
            const pos = Math.min(Math.max(op.pos, cursor), this._fullText.length);
            markup += GLib.markup_escape_text(this._fullText.slice(cursor, pos), -1);
            markup += op.tag;
            cursor = pos;
        }
        markup += GLib.markup_escape_text(this._fullText.slice(cursor), -1);
        this._label.clutter_text.set_markup(markup);
    }

    _scrollToSentence() {
        if (!this._sentenceSpan)
            return;

        const adjustment = this._scroll.vadjustment;
        const ratio = this._sentenceSpan.start /
            Math.max(1, this._fullText.length);
        GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            const range = Math.max(0, adjustment.upper - adjustment.page_size);
            adjustment.value = ratio * range;
            return GLib.SOURCE_REMOVE;
        });
    }

    _applyAppearance() {
        const size = this._settings.get_int('font-size');
        const font = this._settings.get_string('font');
        let style = `font-size: ${size}px;`;
        if (font === 'opendyslexic')
            style += ' font-family: "OpenDyslexic", sans-serif;';
        this._label.set_style(style);
        this.opacity = Math.round(255 * this._settings.get_double('opacity'));
    }

    _cancelKaraokeTimeout() {
        if (this._karaokeId) {
            GLib.source_remove(this._karaokeId);
            this._karaokeId = 0;
        }
    }

    _cancelKaraoke() {
        this._cancelKaraokeTimeout();
        this._karaokeWords = [];
        this._karaokeWord = -1;
        this._sentenceSpan = null;
        this._wordSpan = null;
    }

    _setWidthForMonitor() {
        const monitor = this._currentMonitor();
        this._width = Math.min(MAX_WIDTH, monitor.width - 2 * MARGIN);
        this.set_width(this._width);
    }

    _resizeContent() {
        const monitor = this._currentMonitor();

        // Size the scrolling area to the content, capped so the overlay
        // never covers more than a slice of the screen.
        const contentWidth = Math.max(100, this._width - 32);
        const [, naturalHeight] = this._label.get_preferred_height(contentWidth);
        const maxHeight = Math.floor(monitor.height * MAX_HEIGHT_RATIO);
        this._scroll.set_height(Math.min(Math.max(naturalHeight, 24), maxHeight));
    }

    _place() {
        const monitor = this._currentMonitor();

        let x = this._settings.get_int('overlay-x');
        let y = this._settings.get_int('overlay-y');
        if (x < 0 || y < 0) {
            const [pointerX, pointerY] = global.get_pointer();
            x = pointerX + 16;
            y = pointerY + 16;
        }

        const [clampedX, clampedY] = this._clamp(x, y, monitor);
        this.set_position(clampedX, clampedY);
    }

    _clamp(x, y, monitor) {
        const [width, height] = this.get_size();
        const minX = monitor.x + MARGIN;
        const minY = monitor.y + MARGIN;
        const maxX = monitor.x + monitor.width - MARGIN - width;
        const maxY = monitor.y + monitor.height - MARGIN - height;

        return [
            Math.min(Math.max(x, minX), Math.max(minX, maxX)),
            Math.min(Math.max(y, minY), Math.max(minY, maxY)),
        ];
    }

    _currentMonitor() {
        const [pointerX, pointerY] = global.get_pointer();
        for (const monitor of Main.layoutManager.monitors) {
            if (pointerX >= monitor.x && pointerX < monitor.x + monitor.width &&
                pointerY >= monitor.y && pointerY < monitor.y + monitor.height)
                return monitor;
        }
        return Main.layoutManager.primaryMonitor ??
            {x: 0, y: 0, width: 1024, height: 768};
    }

    _clampToCurrentMonitor() {
        const monitor = this._currentMonitor();
        const [x, y] = this.get_position();
        const [clampedX, clampedY] = this._clamp(x, y, monitor);
        this.set_position(clampedX, clampedY);
    }

    _savePosition() {
        const [x, y] = this.get_position();
        this._settings.set_int('overlay-x', x);
        this._settings.set_int('overlay-y', y);
    }

    _cancelNoticeTimeout() {
        if (this._noticeTimeout) {
            GLib.source_remove(this._noticeTimeout);
            this._noticeTimeout = 0;
        }
    }

    destroy() {
        this._cancelNoticeTimeout();
        this._cancelKaraoke();
        this._settings.disconnectObject(this);
        Main.layoutManager.removeChrome(this);
        super.destroy();
    }
});
