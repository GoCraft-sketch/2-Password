/* ============================================================
   2 Password - Shared core constants
   Used by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
import type { CoreConstantsModule } from "../../types/shared/core-modules";

declare const module: { exports: unknown } | undefined;

(function (root: typeof globalThis, factory: () => CoreConstantsModule) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.PasswordCoreConstants = factory();
    }
})(typeof globalThis !== "undefined" ? globalThis : (this as unknown as typeof globalThis), function (): CoreConstantsModule {
    "use strict";

    const CHARS = Object.freeze({
        upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
        lower: "abcdefghijklmnopqrstuvwxyz",
        numbers: "0123456789",
        symbols: "!@#$%^&*()-_=+[]{};:,.<>?/|~"
    });

    // Visually similar characters (including common pairs such as 5/S, 2/Z, 8/B, and 6/G)
    const SIMILAR = "lI1O0o5S8B2Z6G";

    const LIMITS = Object.freeze({
        minLength: 1,
        maxLength: 60,
        defaultLength: 16,
        minWords: 3,
        maxWords: 10,
        defaultWords: 6
    });

    const MAX_RANDOM = 0x100000000; // 2^32
    const AUTO_CLEAR_SECONDS = 60;
    const MIN_WORDLIST_SIZE = 100;

    const DEFAULT_SETTINGS = Object.freeze({
        mode: "password",
        length: LIMITS.defaultLength,
        wordCount: LIMITS.defaultWords,
        upper: true,
        lower: true,
        numbers: true,
        symbols: true,
        excludeSimilar: false,
        autoClear: true,
        lang: "ar"
    });

    function parseStrictInt(value: unknown): number | null {
        if (typeof value === "number") {
            return Number.isFinite(value) ? Math.trunc(value) : null;
        }
        if (typeof value === "string") {
            const trimmed = value.trim();
            if (!/^[+-]?\d+$/.test(trimmed)) return null;
            const parsed = Number(trimmed);
            return Number.isSafeInteger(parsed) ? parsed : null;
        }
        return null;
    }

    function clampInt(value: unknown, min: number, max: number, fallback: number): number {
        const parsed = parseStrictInt(value);
        if (parsed === null) return fallback;
        return Math.max(min, Math.min(max, parsed));
    }

    return {
        CHARS: CHARS,
        SIMILAR: SIMILAR,
        LIMITS: LIMITS,
        MAX_RANDOM: MAX_RANDOM,
        AUTO_CLEAR_SECONDS: AUTO_CLEAR_SECONDS,
        MIN_WORDLIST_SIZE: MIN_WORDLIST_SIZE,
        DEFAULT_SETTINGS: DEFAULT_SETTINGS,
        clampInt: clampInt
    };
});
