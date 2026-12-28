(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js"), require("./secure-random.js"), require("./entropy-calculator.js"));
    }
    else {
        root.PasswordCorePassphraseGenerator = factory(root.PasswordCoreConstants, root.PasswordCoreSecureRandom, root.PasswordCoreEntropyCalculator);
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function (constants, secureRandom, entropyCalculator) {
    "use strict";
    const LIMITS = constants.LIMITS;
    const MIN_WORDLIST_SIZE = constants.MIN_WORDLIST_SIZE;
    const clampInt = constants.clampInt;
    const SecureRandom = secureRandom.SecureRandom;
    const EntropyCalculator = entropyCalculator.EntropyCalculator;
    /* ---------- Passphrase generation (Diceware) ---------- */
    class PassphraseGenerator {
        random;
        constructor(cryptoImpl) {
            this.random = new SecureRandom(cryptoImpl);
        }
        /** Rejects wordlists containing non-string or empty entries. */
        static isValidWordlist(list) {
            for (let i = 0; i < list.length; i++) {
                const word = list[i];
                if (typeof word !== "string" || word.length === 0)
                    return false;
            }
            return true;
        }
        static resolveWordlist(options) {
            if (options && Array.isArray(options.wordlist) && options.wordlist.length > 0) {
                return options.wordlist;
            }
            const globalWords = globalThis.TWO_PASSWORD_WORDS;
            if (Array.isArray(globalWords)) {
                return globalWords;
            }
            return null;
        }
        generate(options) {
            const opts = options || {};
            const wordCount = clampInt(opts.wordCount, LIMITS.minWords, LIMITS.maxWords, LIMITS.defaultWords);
            const list = PassphraseGenerator.resolveWordlist(opts);
            if (!list || list.length < MIN_WORDLIST_SIZE || !PassphraseGenerator.isValidWordlist(list)) {
                return { error: "NO_WORDLIST" };
            }
            const separator = typeof opts.separator === "string" && opts.separator.length > 0 ? opts.separator : "-";
            const words = [];
            for (let i = 0; i < wordCount; i++) {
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
});
