/* ============================================================
   2 Password — Shared clipboard auto-clear policy
   Used by the desktop app (Electron main process), the web app
   (PWA), and automated tests (Node.js). It does not depend on
   the DOM or the network.
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        /** @type {any} */ (root).ClipboardPolicy = factory();
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    /**
     * @typedef {"cleared" | "changed" | "unverified" | "unsupported" | "invalid" | "clear-failed"} ClipboardClearStatus
     * @typedef {{ status: ClipboardClearStatus }} ClipboardClearResult
     * @typedef {{ readText?: () => unknown, clear?: () => unknown, writeText?: (text: string) => unknown } | null | undefined} ClipboardAdapter
     */

    var STATUS = Object.freeze({
        CLEARED: "cleared",
        CHANGED: "changed",
        UNVERIFIED: "unverified",
        UNSUPPORTED: "unsupported",
        INVALID: "invalid",
        CLEAR_FAILED: "clear-failed"
    });

    /**
     * @param {unknown} value
     * @returns {boolean}
     */
    function isNonEmptyString(value) {
        return typeof value === "string" && value.length > 0;
    }

    /**
     * @param {unknown} expectedText
     * @param {unknown} currentText
     * @returns {boolean}
     */
    function shouldClearClipboard(expectedText, currentText) {
        return isNonEmptyString(expectedText) && currentText === expectedText;
    }

    /**
     * @param {unknown} value
     * @returns {Promise<unknown>}
     */
    async function settle(value) {
        return value && typeof (/** @type {any} */ (value).then) === "function" ? await value : value;
    }

    /**
     * Read the current clipboard and clear it only when its text still matches
     * expectedText exactly. The clipboard is never written or cleared unless a
     * successful read returned the expected non-empty text.
     *
     * Supports asynchronous APIs (Electron, modern browsers) and synchronous
     * clipboard adapters through the same shape.
     *
     * @param {ClipboardAdapter} clipboard
     * @param {string} expectedText
     * @returns {Promise<ClipboardClearResult>}
     */
    async function clearIfUnchanged(clipboard, expectedText) {
        if (!isNonEmptyString(expectedText)) {
            return { status: STATUS.INVALID };
        }
        if (!clipboard || typeof clipboard.readText !== "function") {
            return { status: STATUS.UNSUPPORTED };
        }

        var current;
        try {
            current = await settle(clipboard.readText());
        } catch (error) {
            return { status: STATUS.UNVERIFIED };
        }
        if (!shouldClearClipboard(expectedText, current)) {
            return { status: STATUS.CHANGED };
        }

        try {
            if (typeof clipboard.clear === "function") {
                await settle(clipboard.clear());
            } else if (typeof clipboard.writeText === "function") {
                await settle(clipboard.writeText(""));
            } else {
                return { status: STATUS.UNSUPPORTED };
            }
        } catch (error) {
            return { status: STATUS.CLEAR_FAILED };
        }

        return { status: STATUS.CLEARED };
    }

    return Object.freeze({
        STATUS: STATUS,
        shouldClearClipboard: shouldClearClipboard,
        clearIfUnchanged: clearIfUnchanged
    });
});
