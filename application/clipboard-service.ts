"use strict";

/**
 * Application-layer clipboard service.
 *
 * Owns the pending-copy timer and graceful-quit verification while delegating
 * every clear decision to the shared exact-match clipboard policy. The main
 * process supplies Electron's clipboard adapter and a renderer notification
 * callback; tests can supply fakes and deterministic timers.
 */

import type { ClipboardClearResult } from "../types/shared/core.js";

export type ClipboardAdapter =
    | {
          readText?: () => unknown;
          clear?: () => unknown;
          writeText?: (text: string) => unknown;
      }
    | null
    | undefined;

type TimerHandle = ReturnType<typeof setTimeout>;

export interface ClipboardPolicyLike {
    STATUS: { CLEARED: string; UNVERIFIED: string };
    clearIfUnchanged(clipboard: ClipboardAdapter, expectedText: string): Promise<ClipboardClearResult>;
}

const defaultPolicy = require("../src/clipboard-policy.js") as ClipboardPolicyLike;

const MAX_CLIPBOARD_TEXT_LENGTH = 10000;
const MIN_CLEAR_DELAY_MS = 1000;
const MAX_CLEAR_DELAY_MS = 600000;

export interface ClipboardServiceOptions {
    clipboard: ClipboardAdapter;
    policy?: ClipboardPolicyLike;
    onCleared?: () => void;
    setTimeoutFn?: (callback: () => void, ms: number) => TimerHandle;
    clearTimeoutFn?: (handle: TimerHandle) => void;
    logger?: Pick<Console, "error">;
}

export class ClipboardService {
    #clipboard: ClipboardAdapter;
    #policy: ClipboardPolicyLike;
    #onCleared: () => void;
    #setTimeoutFn: (callback: () => void, ms: number) => TimerHandle;
    #clearTimeoutFn: (handle: TimerHandle) => void;
    #logger: Pick<Console, "error">;
    #clearTimer: TimerHandle | null = null;
    #pendingText: string | null = null;
    #writeQueue: Promise<void> = Promise.resolve();
    #quitCheckInProgress = false;
    #quitCheckComplete = false;

    constructor(options: ClipboardServiceOptions) {
        this.#clipboard = options.clipboard;
        this.#policy = options.policy || defaultPolicy;
        this.#onCleared = options.onCleared || (() => {});
        this.#setTimeoutFn = options.setTimeoutFn || ((callback, ms) => setTimeout(callback, ms));
        this.#clearTimeoutFn = options.clearTimeoutFn || ((handle) => clearTimeout(handle));
        this.#logger = options.logger || console;
    }

    hasPendingText(): boolean {
        return this.#pendingText !== null;
    }

    get quitCheckComplete(): boolean {
        return this.#quitCheckComplete;
    }

    /**
     * Writes validated text to the clipboard and schedules a verified clear when
     * a supported delay is supplied. Invalid input never touches the clipboard.
     */
    async copyText(text: unknown, clearAfterMs?: unknown): Promise<boolean> {
        if (typeof text !== "string" || text.length === 0 || text.length > MAX_CLIPBOARD_TEXT_LENGTH) {
            return false;
        }

        // Serialize writes so a slower older write can never resolve after a newer
        // copy and cancel or overwrite the newer pending auto-clear state.
        const result = this.#writeQueue.then(() => this.#performCopy(text, clearAfterMs));
        this.#writeQueue = result.then(
            () => undefined,
            () => undefined
        );
        return result;
    }

    async #performCopy(text: string, clearAfterMs?: unknown): Promise<boolean> {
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
     */
    cancelPendingClear(): void {
        if (this.#clearTimer) {
            this.#clearTimeoutFn(this.#clearTimer);
            this.#clearTimer = null;
        }
        this.#pendingText = null;
    }

    /**
     * Clears the clipboard only if it still holds expectedText. The renderer is
     * notified only when the matching clear succeeded for the latest pending copy.
     */
    async clearPending(expectedText: string | null | undefined, notifyRenderer: boolean): Promise<boolean> {
        if (!expectedText) return false;

        let result: ClipboardClearResult;
        try {
            const clipboard = this.#clipboard;
            const ClipboardPolicy = this.#policy;
            result = await ClipboardPolicy.clearIfUnchanged(clipboard, expectedText);
        } catch (error) {
            result = { status: this.#policy.STATUS.UNVERIFIED as ClipboardClearResult["status"] };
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
     */
    prepareQuit(): "allow" | "wait" | "start" {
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
     */
    async clearOnQuit(): Promise<boolean> {
        try {
            return await this.clearPending(this.#pendingText, false).catch(() => false);
        } finally {
            this.#quitCheckInProgress = false;
            this.#quitCheckComplete = true;
        }
    }

    /**
     * Releases timer state when the application quits without a pending check.
     */
    dispose(): void {
        this.cancelPendingClear();
    }
}
