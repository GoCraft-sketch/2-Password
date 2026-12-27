(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js"));
    }
    else {
        root.PasswordCoreSecureRandom = factory(root.PasswordCoreConstants);
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function (constants) {
    "use strict";
    const MAX_RANDOM = constants.MAX_RANDOM;
    /* ---------- Unbiased secure random selection ---------- */
    class SecureRandom {
        cryptoImpl;
        constructor(cryptoImpl) {
            this.cryptoImpl = cryptoImpl || null;
        }
        #resolveCrypto() {
            if (this.cryptoImpl)
                return this.cryptoImpl;
            if (typeof globalThis !== "undefined" && globalThis.crypto)
                return globalThis.crypto;
            return null;
        }
        /**
         * Returns an unbiased integer in [0, max). Rejects values beyond the
         * largest multiple of max within 2^32 so every value is equally likely.
         */
        nextIndex(max) {
            if (typeof max !== "number" || !Number.isInteger(max) || max < 0 || max > MAX_RANDOM) {
                throw new RangeError("max must be an integer between 0 and 2^32");
            }
            if (max <= 1)
                return 0;
            const cryptoObj = this.#resolveCrypto();
            if (!cryptoObj || typeof cryptoObj.getRandomValues !== "function") {
                throw new Error("Secure random generator is unavailable");
            }
            const limit = Math.floor(MAX_RANDOM / max) * max;
            const buffer = new Uint32Array(1);
            let value;
            do {
                cryptoObj.getRandomValues(buffer);
                value = buffer[0];
            } while (value >= limit);
            return value % max;
        }
        /** In-place Fisher-Yates shuffle using the unbiased random source. */
        shuffle(list) {
            for (let i = list.length - 1; i > 0; i--) {
                const j = this.nextIndex(i + 1);
                const temp = list[i];
                list[i] = list[j];
                list[j] = temp;
            }
            return list;
        }
    }
    function secureRandomIndex(max, cryptoImpl) {
        return new SecureRandom(cryptoImpl).nextIndex(max);
    }
    function shuffle(list, cryptoImpl) {
        return new SecureRandom(cryptoImpl).shuffle(list);
    }
    return {
        MAX_RANDOM: MAX_RANDOM,
        SecureRandom: SecureRandom,
        secureRandomIndex: secureRandomIndex,
        shuffle: shuffle
    };
});
