(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js"), require("./secure-random.js"), require("./charset-policy.js"), require("./entropy-calculator.js"));
    }
    else {
        root.PasswordCorePasswordGenerator = factory(root.PasswordCoreConstants, root.PasswordCoreSecureRandom, root.PasswordCoreCharsetPolicy, root.PasswordCoreEntropyCalculator);
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function (constants, secureRandom, charsetPolicy, entropyCalculator) {
    "use strict";
    const LIMITS = constants.LIMITS;
    const clampInt = constants.clampInt;
    const SecureRandom = secureRandom.SecureRandom;
    const CharsetPolicy = charsetPolicy.CharsetPolicy;
    const EntropyCalculator = entropyCalculator.EntropyCalculator;
    /* ---------- Password generation ---------- */
    class PasswordGenerator {
        random;
        constructor(cryptoImpl) {
            this.random = new SecureRandom(cryptoImpl);
        }
        generate(options) {
            const opts = options || {};
            const length = clampInt(opts.length, LIMITS.minLength, LIMITS.maxLength, LIMITS.defaultLength);
            const groups = CharsetPolicy.enabledGroups(opts);
            if (groups.length === 0) {
                return { error: "NO_CHARSET" };
            }
            const pool = CharsetPolicy.buildPool(opts);
            const chars = [];
            // Ensure at least one character from every enabled set (as far as the length allows).
            const required = this.random.shuffle(groups.slice()).slice(0, Math.min(groups.length, length));
            for (let r = 0; r < required.length; r++) {
                const groupChars = required[r].chars;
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
});
