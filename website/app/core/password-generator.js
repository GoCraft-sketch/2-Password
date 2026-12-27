/* ============================================================
   2 Password — Password generator
   Shared by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(
            require("./constants.js"),
            require("./secure-random.js"),
            require("./charset-policy.js"),
            require("./entropy-calculator.js")
        );
    } else {
        var globalScope = /** @type {any} */ (root);
        globalScope.PasswordCorePasswordGenerator = factory(
            globalScope.PasswordCoreConstants,
            globalScope.PasswordCoreSecureRandom,
            globalScope.PasswordCoreCharsetPolicy,
            globalScope.PasswordCoreEntropyCalculator
        );
    }
})(
    typeof globalThis !== "undefined" ? globalThis : this,
    /**
     * @param {import("../../types/shared/core-modules").CoreConstantsModule} constants
     * @param {import("../../types/shared/core-modules").CoreSecureRandomModule} secureRandom
     * @param {import("../../types/shared/core-modules").CoreCharsetPolicyModule} charsetPolicy
     * @param {import("../../types/shared/core-modules").CoreEntropyCalculatorModule} entropyCalculator
     */
    function (constants, secureRandom, charsetPolicy, entropyCalculator) {
        "use strict";

        /**
         * @typedef {import("../../types/shared/core").CryptoSource} CryptoSource
         * @typedef {import("../../types/shared/core").PasswordGeneratorOptions} PasswordGeneratorOptions
         * @typedef {import("../../types/shared/core").PasswordResult} PasswordResult
         * @typedef {import("../../types/shared/core").GenerationFailure} GenerationFailure
         */

        var LIMITS = constants.LIMITS;
        var clampInt = constants.clampInt;
        var SecureRandom = secureRandom.SecureRandom;
        var CharsetPolicy = charsetPolicy.CharsetPolicy;
        var EntropyCalculator = entropyCalculator.EntropyCalculator;

        /* ---------- Password generation ---------- */
        class PasswordGenerator {
            /** @param {CryptoSource | null} [cryptoImpl] */
            constructor(cryptoImpl) {
                this.random = new SecureRandom(cryptoImpl);
            }

            /**
             * @param {PasswordGeneratorOptions | null | undefined} [options]
             * @returns {PasswordResult | GenerationFailure}
             */
            generate(options) {
                var opts = options || {};
                var length = clampInt(opts.length, LIMITS.minLength, LIMITS.maxLength, LIMITS.defaultLength);
                var groups = CharsetPolicy.enabledGroups(opts);

                if (groups.length === 0) {
                    return { error: "NO_CHARSET" };
                }

                var pool = CharsetPolicy.buildPool(opts);
                /** @type {string[]} */
                var chars = [];

                // Ensure at least one character from every enabled set (as far as the length allows).
                var required = this.random.shuffle(groups.slice()).slice(0, Math.min(groups.length, length));
                for (var r = 0; r < required.length; r++) {
                    var groupChars = required[r].chars;
                    chars.push(groupChars[this.random.nextIndex(groupChars.length)]);
                }

                // The remaining characters are random from the combined set.
                while (chars.length < length) {
                    chars.push(pool[this.random.nextIndex(pool.length)]);
                }

                this.random.shuffle(chars);

                return {
                    password: chars.join(""),
                    length: length,
                    poolSize: pool.length,
                    groupsUsed: groups.length,
                    entropyBits: EntropyCalculator.forPassword(length, pool.length)
                };
            }
        }

        return {
            PasswordGenerator: PasswordGenerator
        };
    }
);
