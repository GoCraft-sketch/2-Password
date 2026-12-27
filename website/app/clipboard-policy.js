(function (root, factory) {
    if (typeof module === "object" && module && module.exports) {
        module.exports = factory();
    }
    else {
        root.ClipboardPolicy = factory();
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";
    const STATUS = Object.freeze({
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
     * Supports asynchronous APIs (Electron, modern browsers) and synchronous
     * clipboard adapters through the same shape.
     */
    async function clearIfUnchanged(clipboard, expectedText) {
        if (!isNonEmptyString(expectedText)) {
            return { status: STATUS.INVALID };
        }
        if (!clipboard || typeof clipboard.readText !== "function") {
            return { status: STATUS.UNSUPPORTED };
        }
        let current;
        try {
            current = await settle(clipboard.readText());
        }
        catch (error) {
            return { status: STATUS.UNVERIFIED };
        }
        if (!shouldClearClipboard(expectedText, current)) {
            return { status: STATUS.CHANGED };
        }
        try {
            if (typeof clipboard.clear === "function") {
                await settle(clipboard.clear());
            }
            else if (typeof clipboard.writeText === "function") {
                await settle(clipboard.writeText(""));
            }
            else {
                return { status: STATUS.UNSUPPORTED };
            }
        }
        catch (error) {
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
