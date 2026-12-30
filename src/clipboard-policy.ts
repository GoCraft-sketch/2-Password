/* ============================================================
   2 Password — Shared clipboard auto-clear policy
   Used by the desktop app (Electron main process), the web app
   (PWA), and automated tests (Node.js). It does not depend on
   the DOM or the network.
   ============================================================ */
import type { ClipboardAdapter, ClipboardClearResult } from "../types/shared/core.js";
import type { ClipboardPolicyModule, ClipboardPolicyStatus } from "../types/shared/facades.js";

declare const module: { exports: unknown } | undefined;

(function (root: typeof globalThis, factory: () => ClipboardPolicyModule) {
    if (typeof module === "object" && module && module.exports) {
        module.exports = factory();
    } else {
        root.ClipboardPolicy = factory();
    }
})(typeof globalThis !== "undefined" ? globalThis : (this as unknown as typeof globalThis), function () {
    "use strict";

    const STATUS: ClipboardPolicyStatus = Object.freeze({
        CLEARED: "cleared",
        CHANGED: "changed",
        UNVERIFIED: "unverified",
        UNSUPPORTED: "unsupported",
        INVALID: "invalid",
        CLEAR_FAILED: "clear-failed"
    });

    function isNonEmptyString(value: unknown): value is string {
        return typeof value === "string" && value.length > 0;
    }

    function shouldClearClipboard(expectedText: unknown, currentText: unknown): boolean {
        return isNonEmptyString(expectedText) && currentText === expectedText;
    }

    async function settle(value: unknown): Promise<unknown> {
        return value && typeof (value as { then?: unknown }).then === "function" ? await (value as PromiseLike<unknown>) : value;
    }

    /**
     * Read the current clipboard and clear it only when its text still matches
     * expectedText exactly. The clipboard is never written or cleared unless a
     * successful read returned the expected non-empty text.
     *
     * Supports asynchronous APIs (Electron, modern browsers) and synchronous
     * clipboard adapters through the same shape.
     */
    async function clearIfUnchanged(clipboard: ClipboardAdapter | null | undefined, expectedText: string): Promise<ClipboardClearResult> {
        if (!isNonEmptyString(expectedText)) {
            return { status: STATUS.INVALID };
        }
        if (!clipboard || typeof clipboard.readText !== "function") {
            return { status: STATUS.UNSUPPORTED };
        }

        let current: unknown;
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
