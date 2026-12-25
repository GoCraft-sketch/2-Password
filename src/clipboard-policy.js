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
        root.ClipboardPolicy = factory();
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    var STATUS = Object.freeze({
        CLEARED: "cleared",
        CHANGED: "changed",
        UNVERIFIED: "unverified",
        UNSUPPORTED: "unsupported",
        INVALID: "invalid",
        CLEAR_FAILED: "clear-failed"
    });

    function isNonEmptyString(value) {
        return typeof value === "string" && value.length > 0;
    }

    function shouldClearClipboard(expectedText, currentText) {
        return isNonEmptyString(expectedText) && currentText === expectedText;
    }

    async function settle(value) {
        return value && typeof value.then === "function" ? await value : value;
    }

    /**
     * Read the current clipboard and clear it only when its text still matches
     * expectedText exactly. The clipboard is never written or cleared unless a
     * successful read returned the expected non-empty text.
     *
     * Supports asynchronous APIs (Electron 45, modern browsers) and synchronous
     * APIs (Electron 22 Legacy build) through the same adapter shape.
     *
     * @param {{ readText?: Function, clear?: Function, writeText?: Function } | null | undefined} clipboard
     * @param {string} expectedText
     * @returns {Promise<{ status: string }>}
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
