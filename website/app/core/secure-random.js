/* ============================================================
   2 Password — Unbiased secure random selection
   Shared by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js"));
    } else {
        /** @type {any} */ (root).PasswordCoreSecureRandom = factory(/** @type {any} */ (root).PasswordCoreConstants);
    }
})(
    typeof globalThis !== "undefined" ? globalThis : this,
    /** @param {import("../../types/shared/core-modules").CoreConstantsModule} constants */
    function (constants) {
        "use strict";

        /**
         * @typedef {import("../../types/shared/core").CryptoSource} CryptoSource
         */

        var MAX_RANDOM = constants.MAX_RANDOM;

        /* ---------- Unbiased secure random selection ---------- */
        class SecureRandom {
            /** @param {CryptoSource | null | undefined} [cryptoImpl] */
            constructor(cryptoImpl) {
                /** @type {CryptoSource | null} */
                this.cryptoImpl = cryptoImpl || null;
            }

            /** @returns {CryptoSource | null} */
            #resolveCrypto() {
                if (this.cryptoImpl) return this.cryptoImpl;
                if (typeof globalThis !== "undefined" && globalThis.crypto) return globalThis.crypto;
                return null;
            }

            /**
             * Returns an unbiased integer in [0, max). Rejects values beyond the
             * largest multiple of max within 2^32 so every value is equally likely.
             *
             * @param {number} max
             * @returns {number}
             */
            nextIndex(max) {
                if (typeof max !== "number" || !Number.isInteger(max) || max < 0 || max > MAX_RANDOM) {
                    throw new RangeError("max must be an integer between 0 and 2^32");
                }
                if (max <= 1) return 0;

                var cryptoObj = this.#resolveCrypto();
                if (!cryptoObj || typeof cryptoObj.getRandomValues !== "function") {
                    throw new Error("Secure random generator is unavailable");
                }

                var limit = Math.floor(MAX_RANDOM / max) * max;
                var buffer = new Uint32Array(1);
                var value;

                do {
                    cryptoObj.getRandomValues(buffer);
                    value = buffer[0];
                } while (value >= limit);

                return value % max;
            }

            /**
             * In-place Fisher-Yates shuffle using the unbiased random source.
             *
             * @template T
             * @param {T[]} list
             * @returns {T[]}
             */
            shuffle(list) {
                for (var i = list.length - 1; i > 0; i--) {
                    var j = this.nextIndex(i + 1);
                    var temp = list[i];
                    list[i] = list[j];
                    list[j] = temp;
                }
                return list;
            }
        }

        /**
         * @param {number} max
         * @param {CryptoSource | null} [cryptoImpl]
         * @returns {number}
         */
        function secureRandomIndex(max, cryptoImpl) {
            return new SecureRandom(cryptoImpl).nextIndex(max);
        }

        /**
         * @template T
         * @param {T[]} list
         * @param {CryptoSource | null} [cryptoImpl]
         * @returns {T[]}
         */
        function shuffle(list, cryptoImpl) {
            return new SecureRandom(cryptoImpl).shuffle(list);
        }

        return {
            MAX_RANDOM: MAX_RANDOM,
            SecureRandom: SecureRandom,
            secureRandomIndex: secureRandomIndex,
            shuffle: shuffle
        };
    }
);
