(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js"));
    }
    else {
        root.PasswordCoreEntropyCalculator = factory(root.PasswordCoreConstants);
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function (constants) {
    "use strict";
    const CHARS = constants.CHARS;
    /* ---------- Entropy ---------- */
    class EntropyCalculator {
        static forPassword(length, poolSize) {
            return Math.round(length * Math.log2(poolSize));
        }
        static forPassphrase(wordCount, wordlistSize) {
            return Math.round(wordCount * Math.log2(wordlistSize));
        }
        static estimatePoolSize(pwd) {
            let pool = 0;
            if (/[a-z]/.test(pwd))
                pool += 26;
            if (/[A-Z]/.test(pwd))
                pool += 26;
            if (/[0-9]/.test(pwd))
                pool += 10;
            if (/[\u0600-\u06FF]/.test(pwd))
                pool += 28;
            if (/[^A-Za-z0-9\u0600-\u06FF\s]/.test(pwd))
                pool += CHARS.symbols.length;
            if (/\s/.test(pwd))
                pool += 1;
            return Math.max(pool, 1);
        }
    }
    return {
        EntropyCalculator: EntropyCalculator
    };
});
