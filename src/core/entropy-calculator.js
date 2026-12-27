/* ============================================================
   2 Password — Entropy calculator
   Shared by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js"));
    } else {
        /** @type {any} */ (root).PasswordCoreEntropyCalculator = factory(/** @type {any} */ (root).PasswordCoreConstants);
    }
})(
    typeof globalThis !== "undefined" ? globalThis : this,
    /** @param {import("../../types/shared/core-modules").CoreConstantsModule} constants */
    function (constants) {
        "use strict";

        var CHARS = constants.CHARS;

        /* ---------- Entropy ---------- */
        class EntropyCalculator {
            /**
             * @param {number} length
             * @param {number} poolSize
             * @returns {number}
             */
            static forPassword(length, poolSize) {
                return Math.round(length * Math.log2(poolSize));
            }

            /**
             * @param {number} wordCount
             * @param {number} wordlistSize
             * @returns {number}
             */
            static forPassphrase(wordCount, wordlistSize) {
                return Math.round(wordCount * Math.log2(wordlistSize));
            }

            /**
             * @param {string} pwd
             * @returns {number}
             */
            static estimatePoolSize(pwd) {
                var pool = 0;
                if (/[a-z]/.test(pwd)) pool += 26;
                if (/[A-Z]/.test(pwd)) pool += 26;
                if (/[0-9]/.test(pwd)) pool += 10;
                if (/[\u0600-\u06FF]/.test(pwd)) pool += 28;
                if (/[^A-Za-z0-9\u0600-\u06FF\s]/.test(pwd)) pool += CHARS.symbols.length;
                if (/\s/.test(pwd)) pool += 1;
                return Math.max(pool, 1);
            }
        }

        return {
            EntropyCalculator: EntropyCalculator
        };
    }
);
