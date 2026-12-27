/* ============================================================
   2 Password — Passphrase generator (Diceware)
   Shared by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js"), require("./secure-random.js"), require("./entropy-calculator.js"));
    } else {
        var globalScope = /** @type {any} */ (root);
        globalScope.PasswordCorePassphraseGenerator = factory(
            globalScope.PasswordCoreConstants,
            globalScope.PasswordCoreSecureRandom,
            globalScope.PasswordCoreEntropyCalculator
        );
    }
})(
    typeof globalThis !== "undefined" ? globalThis : this,
    /**
     * @param {import("../../types/shared/core-modules").CoreConstantsModule} constants
     * @param {import("../../types/shared/core-modules").CoreSecureRandomModule} secureRandom
     * @param {import("../../types/shared/core-modules").CoreEntropyCalculatorModule} entropyCalculator
     */
    function (constants, secureRandom, entropyCalculator) {
        "use strict";

        /**
         * @typedef {import("../../types/shared/core").CryptoSource} CryptoSource
         * @typedef {import("../../types/shared/core").PassphraseGeneratorOptions} PassphraseGeneratorOptions
         * @typedef {import("../../types/shared/core").PassphraseResult} PassphraseResult
         * @typedef {import("../../types/shared/core").GenerationFailure} GenerationFailure
         */

        var LIMITS = constants.LIMITS;
        var MIN_WORDLIST_SIZE = constants.MIN_WORDLIST_SIZE;
        var clampInt = constants.clampInt;
        var SecureRandom = secureRandom.SecureRandom;
        var EntropyCalculator = entropyCalculator.EntropyCalculator;

        /* ---------- Passphrase generation (Diceware) ---------- */
        class PassphraseGenerator {
            /** @param {CryptoSource | null} [cryptoImpl] */
            constructor(cryptoImpl) {
                this.random = new SecureRandom(cryptoImpl);
            }

            /**
             * @param {PassphraseGeneratorOptions | null | undefined} [options]
             * @returns {readonly string[] | null}
             */
            static resolveWordlist(options) {
                if (options && Array.isArray(options.wordlist) && options.wordlist.length > 0) {
                    return options.wordlist;
                }
                var globalWords = /** @type {any} */ (globalThis).TWO_PASSWORD_WORDS;
                if (Array.isArray(globalWords)) {
                    return /** @type {readonly string[]} */ (globalWords);
                }
                return null;
            }

            /**
             * @param {PassphraseGeneratorOptions | null | undefined} [options]
             * @returns {PassphraseResult | GenerationFailure}
             */
            generate(options) {
                var opts = options || {};
                var wordCount = clampInt(opts.wordCount, LIMITS.minWords, LIMITS.maxWords, LIMITS.defaultWords);
                var list = PassphraseGenerator.resolveWordlist(opts);

                if (!list || list.length < MIN_WORDLIST_SIZE) {
                    return { error: "NO_WORDLIST" };
                }

                var separator = typeof opts.separator === "string" && opts.separator.length > 0 ? opts.separator : "-";
                /** @type {string[]} */
                var words = [];
                for (var i = 0; i < wordCount; i++) {
                    words.push(list[this.random.nextIndex(list.length)]);
                }

                return {
                    password: words.join(separator),
                    words: wordCount,
                    wordlistSize: list.length,
                    entropyBits: EntropyCalculator.forPassphrase(wordCount, list.length)
                };
            }
        }

        return {
            PassphraseGenerator: PassphraseGenerator
        };
    }
);
