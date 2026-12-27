"use strict";

/**
 * Application-layer clipboard service.
 *
 * Owns the pending-copy timer and graceful-quit verification while delegating
 * every clear decision to the shared exact-match clipboard policy. The main
 * process supplies Electron's clipboard adapter and a renderer notification
 * callback; tests can supply fakes and deterministic timers.
 */

const defaultPolicy = require("../src/clipboard-policy.js");

/**
 * @typedef {import("../types/shared/core").ClipboardClearResult} ClipboardClearResult
 * @typedef {{ readText?: () => unknown, clear?: () => unknown, writeText?: (text: string) => unknown } | null | undefined} ClipboardAdapter
 * @typedef {ReturnType<typeof setTimeout>} TimerHandle
 * @typedef {{
 *     STATUS: { CLEARED: string, UNVERIFIED: string },
 *     clearIfUnchanged(clipboard: ClipboardAdapter, expectedText: string): Promise<ClipboardClearResult>
 * }} ClipboardPolicyLike
 */

const MAX_CLIPBOARD_TEXT_LENGTH = 10000;
const MIN_CLEAR_DELAY_MS = 1000;
const MAX_CLEAR_DELAY_MS = 600000;

class ClipboardService {
    /** @type {ClipboardAdapter} */
    #clipboard;
    /** @type {ClipboardPolicyLike} */
    #policy;
    /** @type {() => void} */
    #onCleared;
    /** @type {(callback: () => void, ms: number) => TimerHandle} */
    #setTimeoutFn;
    /** @type {(handle: TimerHandle) => void} */
    #clearTimeoutFn;
    /** @type {Pick<Console, "error">} */
    #logger;
    /** @type {TimerHandle | null} */
    #clearTimer = null;
    /** @type {string | null} */
    #pendingText = null;
    #quitCheckInProgress = false;
    #quitCheckComplete = false;

    /**
     * @param {{
     *     clipboard: ClipboardAdapter,
     *     policy?: ClipboardPolicyLike,
     *     onCleared?: () => void,
     *     setTimeoutFn?: (callback: () => void, ms: number) => TimerHandle,
     *     clearTimeoutFn?: (handle: TimerHandle) => void,
     *     logger?: Pick<Console, "error">
     * }} options
     */
    constructor(options) {
        this.#clipboard = options.clipboard;
        this.#policy = options.policy || /** @type {ClipboardPolicyLike} */ (defaultPolicy);
        this.#onCleared = options.onCleared || (() => {});
        this.#setTimeoutFn = options.setTimeoutFn || ((callback, ms) => setTimeout(callback, ms));
        this.#clearTimeoutFn = options.clearTimeoutFn || ((handle) => clearTimeout(handle));
        this.#logger = options.logger || console;
    }

    /** @returns {boolean} */
    hasPendingText() {
        return this.#pendingText !== null;
    }

    /** @returns {boolean} */
    get quitCheckComplete() {
        return this.#quitCheckComplete;
    }

    /**
     * Writes validated text to the clipboard and schedules a verified clear when
     * a supported delay is supplied. Invalid input never touches the clipboard.
     *
     * @param {unknown} text
     * @param {unknown} [clearAfterMs]
     * @returns {Promise<boolean>}
     */
    async copyText(text, clearAfterMs) {
        if (typeof text !== "string" || text.length === 0 || text.length > MAX_CLIPBOARD_TEXT_LENGTH) {
            return false;
        }

        try {
            const clipboard = this.#clipboard;
            if (!clipboard || typeof clipboard.writeText !== "function") {
                throw new Error("Clipboard write is unavailable");
            }
            await clipboard.writeText(text);
        } catch (error) {
            this.#logger.error("Clipboard write failed:", error instanceof Error ? error.message : String(error));
            return false;
        }

        this.cancelPendingClear();

        const delay = Number(clearAfterMs);
        if (Number.isFinite(delay) && delay >= MIN_CLEAR_DELAY_MS && delay <= MAX_CLEAR_DELAY_MS) {
            this.#pendingText = text;
            this.#clearTimer = this.#setTimeoutFn(() => {
                this.#clearTimer = null;
                const expected = this.#pendingText;
                this.clearPending(expected, true).catch(() => {});
            }, delay);
        }

        return true;
    }

    /**
     * Cancels any scheduled clear and forgets the pending clipboard value.
     *
     * @returns {void}
     */
    cancelPendingClear() {
        if (this.#clearTimer) {
            this.#clearTimeoutFn(this.#clearTimer);
            this.#clearTimer = null;
        }
        this.#pendingText = null;
    }

    /**
     * Clears the clipboard only if it still holds expectedText. The renderer is
     * notified only when the matching clear succeeded for the latest pending copy.
     *
     * @param {string | null | undefined} expectedText
     * @param {boolean} notifyRenderer
     * @returns {Promise<boolean>}
     */
    async clearPending(expectedText, notifyRenderer) {
        if (!expectedText) return false;

        let result;
        try {
            const clipboard = this.#clipboard;
            const ClipboardPolicy = this.#policy;
            result = await ClipboardPolicy.clearIfUnchanged(clipboard, expectedText);
        } catch (error) {
            result = { status: this.#policy.STATUS.UNVERIFIED };
        }

        // If a newer copy replaced the pending text while the read was in flight,
        // keep that newer pending state untouched.
        const stillPending = this.#pendingText === expectedText;
        if (stillPending) {
            this.#pendingText = null;
        }

        const cleared = result.status === this.#policy.STATUS.CLEARED;
        if (cleared && stillPending && notifyRenderer) {
            this.#onCleared();
        }
        return cleared;
    }

    /**
     * Coordinates graceful quit: returns "allow" when no verification is needed,
     * "wait" while a verification is in flight, or "start" on the first pass so
     * the caller can preventDefault, await clearOnQuit(), and quit again.
     *
     * @returns {"allow" | "wait" | "start"}
     */
    prepareQuit() {
        if (this.#quitCheckComplete || this.#pendingText === null) {
            return "allow";
        }
        if (this.#quitCheckInProgress) {
            return "wait";
        }

        this.#quitCheckInProgress = true;
        if (this.#clearTimer) {
            this.#clearTimeoutFn(this.#clearTimer);
            this.#clearTimer = null;
        }
        return "start";
    }

    /**
     * Performs the deferred quit verification without notifying the renderer.
     *
     * @returns {Promise<boolean>}
     */
    async clearOnQuit() {
        try {
            return await this.clearPending(this.#pendingText, false).catch(() => false);
        } finally {
            this.#quitCheckInProgress = false;
            this.#quitCheckComplete = true;
        }
    }

    /**
     * Releases timer state when the application quits without a pending check.
     *
     * @returns {void}
     */
    dispose() {
        this.cancelPendingClear();
    }
}

module.exports = {
    ClipboardService
};
