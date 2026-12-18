import St from 'gi://St';

/**
 * Reads the current selection.
 *
 * Wayland gives extensions no direct access to other apps' selections, so we
 * read the PRIMARY selection (the text that was last highlighted) and fall
 * back to the CLIPBOARD. AT-SPI-based capture arrives with the helper in M1.
 *
 * @returns {Promise<string>} the selected text, or '' when nothing is available
 */
export function readSelection() {
    return new Promise(resolve => {
        const clipboard = St.Clipboard.get_default();

        clipboard.get_content(St.ClipboardType.PRIMARY, (_clipboard, text) => {
            if (text && text.trim()) {
                resolve(text);
                return;
            }

            clipboard.get_content(St.ClipboardType.CLIPBOARD, (_clipboard2, fallback) => {
                resolve(fallback ?? '');
            });
        });
    });
}
