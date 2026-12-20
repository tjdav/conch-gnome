import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const IDLE_TIMEOUT_SECONDS = 10 * 60;

/**
 * Owns the conchd helper process and speaks its JSON-lines protocol:
 * commands go in over stdin, events come back over stdout.
 */
export class ConchReader {
    constructor(settings) {
        this._settings = settings;
        this._process = null;
        this._stdout = null;
        this._cancellable = new Gio.Cancellable();
        this._listeners = new Set();
        this._idleId = 0;
    }

    listen(callback) {
        this._listeners.add(callback);
        return callback;
    }

    unlisten(callback) {
        this._listeners.delete(callback);
    }

    send(command) {
        if (!this._ensureProcess())
            return;
        this._touchIdle();

        const stdin = this._process.get_stdin_pipe();
        const bytes = new TextEncoder().encode(`${JSON.stringify(command)}\n`);
        try {
            stdin.write_all(bytes, this._cancellable);
        } catch (e) {
            console.error('Conch: could not talk to the helper', e);
        }
    }

    destroy() {
        if (this._idleId) {
            GLib.source_remove(this._idleId);
            this._idleId = 0;
        }
        this._cancellable.cancel();
        this._listeners.clear();

        if (this._process) {
            // Closing stdin makes the helper exit cleanly.
            try {
                this._process.get_stdin_pipe().close(null);
            } catch (e) {
                // Already closed.
            }
            this._process = null;
        }
        this._stdout = null;
    }

    _ensureProcess() {
        if (this._process)
            return true;

        const helperPath = this._settings.get_string('helper-path');
        if (!helperPath) {
            this._emit({
                event: 'error',
                message: 'Conch helper is not configured (helper-path).',
            });
            return false;
        }

        try {
            this._process = Gio.Subprocess.new([helperPath],
                Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
        } catch (e) {
            this._emit({
                event: 'error',
                message: `Could not start the Conch helper: ${e.message}`,
            });
            return false;
        }

        this._stdout = new Gio.DataInputStream({
            base_stream: this._process.get_stdout_pipe(),
        });
        this._readLine();
        return true;
    }

    _readLine() {
        this._stdout.read_line_async(GLib.PRIORITY_DEFAULT, this._cancellable,
            (stream, result) => {
                let line;
                try {
                    [line] = stream.read_line_finish_utf8(result);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.error('Conch: helper read failed', e);
                    return;
                }

                if (line === null) {
                    const process = this._process;
                    this._process = null;
                    this._stdout = null;
                    if (process)
                        process.wait_async(null, null);
                    return;
                }

                let event;
                try {
                    event = JSON.parse(line);
                } catch (e) {
                    console.error('Conch: bad helper output', line);
                    this._readLine();
                    return;
                }

                this._emit(event);
                this._readLine();
            });
    }

    _emit(event) {
        for (const listener of [...this._listeners])
            listener(event);
    }

    _touchIdle() {
        if (this._idleId)
            GLib.source_remove(this._idleId);

        this._idleId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
            IDLE_TIMEOUT_SECONDS, () => {
                this._idleId = 0;
                if (this._process) {
                    const bytes = new TextEncoder().encode('{"cmd":"quit"}\n');
                    try {
                        this._process.get_stdin_pipe().write_all(bytes, null);
                    } catch (e) {
                        // The helper is already gone.
                    }
                }
                return GLib.SOURCE_REMOVE;
            });
    }
}
