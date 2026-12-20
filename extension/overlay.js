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

/**
 * Floating picture-in-picture panel that shows the text being read.
 *
 * It lives in the shell's chrome layer, so it floats above every window on
 * every workspace, and it can be dragged anywhere.
 */
export const ConchOverlay = GObject.registerClass({
    Signals: {
        'closed': {},
        'control': {param_types: [GObject.TYPE_STRING]},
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
        this._dragOffset = null;
        this._header.connect('button-press-event', (_actor, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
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
    }

    showText(text) {
        this._cancelNoticeTimeout();
        this._setContent(text);
        this._place();
        this.show();
    }

    showReading(text) {
        this._paused = false;
        this._pauseIcon.icon_name = 'media-playback-pause-symbolic';
        this._progressLabel.set_text('');
        this.showText(text);
    }

    setProgress(index, total) {
        this._progressLabel.set_text(`${index + 1} / ${total}`);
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
        this._pauseIcon.icon_name = this._paused
            ? 'media-playback-start-symbolic'
            : 'media-playback-pause-symbolic';
        this.emit('control', this._paused ? 'pause' : 'resume');
    }

    showNotice(message) {
        this._cancelNoticeTimeout();
        this._setContent(message);
        this._place();
        this.show();

        this._noticeTimeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
            NOTICE_TIMEOUT_SECONDS, () => {
                this._noticeTimeout = 0;
                this.emit('closed');
                return GLib.SOURCE_REMOVE;
            });
    }

    hide() {
        this._cancelNoticeTimeout();
        super.hide();
    }

    _setContent(text) {
        const monitor = this._currentMonitor();
        this._width = Math.min(MAX_WIDTH, monitor.width - 2 * MARGIN);
        this.set_width(this._width);

        this._label.set_text(text);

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
        return Main.layoutManager.primaryMonitor;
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
        Main.layoutManager.removeChrome(this);
        super.destroy();
    }
});
