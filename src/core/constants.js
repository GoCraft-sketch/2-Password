/* ============================================================
   2 Password — Shared core constants
   Used by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        /** @type {any} */ (root).PasswordCoreConstants = factory();
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    var CHARS = Object.freeze({
        upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
        lower: "abcdefghijklmnopqrstuvwxyz",
        numbers: "0123456789",
        symbols: "!@#$%^&*()-_=+[]{};:,.<>?/|~"
    });

    // Visually similar characters (including common pairs such as 5/S, 2/Z, 8/B, and 6/G)
    var SIMILAR = "lI1O0o5S8B2Z6G";

    var LIMITS = Object.freeze({
        minLength: 1,
        maxLength: 60,
        defaultLength: 16,
        minWords: 3,
        maxWords: 10,
        defaultWords: 6
    });

    var MAX_RANDOM = 0x100000000; // 2^32
    var AUTO_CLEAR_SECONDS = 60;
    var MIN_WORDLIST_SIZE = 100;

    var DEFAULT_SETTINGS = Object.freeze({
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

    /**
     * @param {unknown} value
     * @param {number} min
     * @param {number} max
     * @param {number} fallback
     * @returns {number}
     */
    function clampInt(value, min, max, fallback) {
        var parsed = parseInt(/** @type {string} */ (value), 10);
        if (!isFinite(parsed)) parsed = fallback;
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
