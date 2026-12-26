/* ============================================================
   2 Password — Shared core logic
   Used by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        /** @type {any} */ (root).PasswordCore = factory();
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    /**
     * @typedef {import("../types/shared/core").CryptoSource} CryptoSource
     * @typedef {import("../types/shared/core").CharacterOptions} CharacterOptions
     * @typedef {import("../types/shared/core").PasswordGeneratorOptions} PasswordGeneratorOptions
     * @typedef {import("../types/shared/core").PassphraseGeneratorOptions} PassphraseGeneratorOptions
     * @typedef {import("../types/shared/core").GenerateOptions} GenerateOptions
     * @typedef {import("../types/shared/core").StrengthOptions} StrengthOptions
     * @typedef {import("../types/shared/core").StrengthLevelKey} StrengthLevelKey
     * @typedef {import("../types/shared/core").EnabledCharsetGroup} EnabledCharsetGroup
     * @typedef {import("../types/shared/core").PasswordResult} PasswordResult
     * @typedef {import("../types/shared/core").PassphraseResult} PassphraseResult
     * @typedef {import("../types/shared/core").GenerationFailure} GenerationFailure
     * @typedef {import("../types/shared/core").GenerationResult} GenerationResult
     * @typedef {import("../types/shared/core").StrengthResult} StrengthResult
     */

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

    // Very common passwords (exact match after lowercasing)
    var COMMON_PASSWORDS = Object.freeze([
        "password",
        "password1",
        "password123",
        "password1234",
        "passw0rd",
        "p@ssw0rd",
        "p@ssword",
        "123456",
        "1234567",
        "12345678",
        "123456789",
        "1234567890",
        "12345",
        "1234",
        "12345678910",
        "111111",
        "1111111",
        "11111111",
        "000000",
        "0000000",
        "666666",
        "888888",
        "654321",
        "123321",
        "qwerty",
        "qwerty123",
        "qwertyuiop",
        "asdfgh",
        "asdfghjkl",
        "zxcvbnm",
        "qazwsx",
        "1q2w3e4r",
        "1qaz2wsx",
        "zaq12wsx",
        "q1w2e3r4",
        "abc123",
        "abcd1234",
        "abc12345",
        "a1b2c3",
        "letmein",
        "welcome",
        "welcome1",
        "admin",
        "admin123",
        "administrator",
        "root",
        "toor",
        "guest",
        "login",
        "master",
        "monkey",
        "dragon",
        "football",
        "baseball",
        "iloveyou",
        "sunshine",
        "princess",
        "trustno1",
        "starwars",
        "whatever",
        "superman",
        "batman",
        "freedom",
        "hello",
        "hello123",
        "changeme",
        "secret",
        "test",
        "test123",
        "user",
        "user123",
        "pass",
        "pass123",
        "mypassword",
        "mysecret",
        "access",
        "shadow",
        "michael",
        "jordan",
        "charlie",
        "donald",
        "كلمةالسر",
        "كلمةالمرور",
        "كلمةالسر123",
        "كلمةالمرور123",
        "محمد",
        "احمد",
        "أحمد",
        "محمود",
        "عبدالله",
        "الله",
        "مصر",
        "السعودية",
        "الرياض",
        "جدة",
        "اهلا",
        "أهلا",
        "مرحبا",
        "سري"
    ]);

    // Common words penalized when they appear inside a password (longer than 3 characters)
    var COMMON_WORDS = Object.freeze([
        "password",
        "passw0rd",
        "admin",
        "welcome",
        "letmein",
        "qwerty",
        "asdf",
        "zxcv",
        "iloveyou",
        "sunshine",
        "princess",
        "football",
        "baseball",
        "dragon",
        "monkey",
        "master",
        "secret",
        "michael",
        "jordan",
        "charlie",
        "superman",
        "batman",
        "login",
        "guest",
        "كلمة",
        "السر",
        "المرور",
        "الله",
        "محمد",
        "احمد",
        "أحمد",
        "محمود",
        "عبدالله",
        "مصر"
    ]);

    var SEQUENCES = Object.freeze([
        "abcdefghijklmnopqrstuvwxyz",
        "0123456789",
        "qwertyuiop",
        "asdfghjkl",
        "zxcvbnm",
        "1qaz2wsx",
        "zaq12wsx"
    ]);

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

    /* ---------- Character set policy ---------- */
    class CharsetPolicy {
        /**
         * @param {string} chars
         * @returns {string}
         */
        static filterSimilar(chars) {
            var result = "";
            for (var i = 0; i < chars.length; i++) {
                if (SIMILAR.indexOf(chars[i]) === -1) result += chars[i];
            }
            return result;
        }

        /**
         * @param {CharacterOptions | null | undefined} [options]
         * @returns {EnabledCharsetGroup[]}
         */
        static enabledGroups(options) {
            var opts = options || {};
            /** @type {EnabledCharsetGroup[]} */
            var groups = [];
            var exclude = Boolean(opts.excludeSimilar);
            /** @type {Array<keyof typeof CHARS>} */
            var names = ["upper", "lower", "numbers", "symbols"];

            for (var i = 0; i < names.length; i++) {
                var name = names[i];
                if (!opts[name]) continue;
                var chars = exclude ? CharsetPolicy.filterSimilar(CHARS[name]) : CHARS[name];
                if (chars.length > 0) groups.push({ name: name, chars: chars });
            }

            return groups;
        }

        /**
         * @param {CharacterOptions | null | undefined} [options]
         * @returns {string}
         */
        static buildPool(options) {
            var groups = CharsetPolicy.enabledGroups(options);
            var pool = "";
            for (var i = 0; i < groups.length; i++) pool += groups[i].chars;
            return pool;
        }
    }

    /**
     * @param {CharacterOptions | null | undefined} [options]
     * @returns {EnabledCharsetGroup[]}
     */
    function getEnabledGroups(options) {
        return CharsetPolicy.enabledGroups(options);
    }

    /**
     * @param {CharacterOptions | null | undefined} [options]
     * @returns {string}
     */
    function buildPool(options) {
        return CharsetPolicy.buildPool(options);
    }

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

    /**
     * @param {PasswordGeneratorOptions | null | undefined} [options]
     * @param {CryptoSource | null} [cryptoImpl]
     * @returns {PasswordResult | GenerationFailure}
     */
    function generatePassword(options, cryptoImpl) {
        return new PasswordGenerator(cryptoImpl).generate(options);
    }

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

    /**
     * @param {PassphraseGeneratorOptions | null | undefined} [options]
     * @returns {readonly string[] | null}
     */
    function getWordlist(options) {
        return PassphraseGenerator.resolveWordlist(options);
    }

    /**
     * @param {PassphraseGeneratorOptions | null | undefined} [options]
     * @param {CryptoSource | null} [cryptoImpl]
     * @returns {PassphraseResult | GenerationFailure}
     */
    function generatePassphrase(options, cryptoImpl) {
        return new PassphraseGenerator(cryptoImpl).generate(options);
    }

    /**
     * @param {GenerateOptions | null | undefined} [options]
     * @param {CryptoSource | null} [cryptoImpl]
     * @returns {GenerationResult}
     */
    function generate(options, cryptoImpl) {
        var opts = options || {};
        return opts.mode === "passphrase" ? generatePassphrase(opts, cryptoImpl) : generatePassword(opts, cryptoImpl);
    }

    /* ---------- Strength evaluation ---------- */
    class StrengthEstimator {
        /**
         * @param {string} pwd
         * @returns {boolean}
         */
        static hasSequenceRun(pwd) {
            var lower = pwd.toLowerCase();
            for (var s = 0; s < SEQUENCES.length; s++) {
                var seq = SEQUENCES[s];
                for (var i = 0; i + 4 <= seq.length; i++) {
                    var part = seq.slice(i, i + 4);
                    if (lower.indexOf(part) !== -1) return true;
                    if (lower.indexOf(part.split("").reverse().join("")) !== -1) return true;
                }
            }
            return false;
        }

        /**
         * @param {unknown} pwd
         * @param {StrengthOptions | null | undefined} [options]
         * @returns {StrengthResult | null}
         */
        evaluate(pwd, options) {
            if (typeof pwd !== "string" || pwd.length === 0) return null;

            var opts = options || {};
            var len = pwd.length;
            var lower = pwd.toLowerCase();
            var score = 0;

            // Length
            if (len >= 8) score += 10;
            if (len >= 12) score += 15;
            if (len >= 16) score += 15;
            if (len >= 24) score += 15;
            if (len >= 32) score += 10;
            if (len >= 48) score += 10;
            if (len >= 60) score += 5;

            // Character-set variety
            var hasUpper = /[A-Z]/.test(pwd);
            var hasLower = /[a-z]/.test(pwd);
            var hasNumber = /[0-9]/.test(pwd);
            // Treat every character that is not a Latin letter, digit, Arabic letter, or space as a symbol.
            var hasSymbol = /[^A-Za-z0-9\u0600-\u06FF\s]/.test(pwd);

            if (hasUpper) score += 8;
            if (hasLower) score += 8;
            if (hasNumber) score += 8;
            if (hasSymbol) score += 12;
            if (hasUpper && hasLower && hasNumber && hasSymbol) score += 10;

            // Weak-pattern penalties
            if (len < 6) score -= 15;
            if (/^(.)\1+$/.test(pwd)) score -= 30;
            if (/^\d+$/.test(pwd)) score -= 20;
            if (/^[a-zA-Z]+$/.test(pwd)) score -= 10;
            if (/(.)\1{2,}/.test(pwd)) score -= 10;
            if (/^(123|abc|qwe|password|admin|111|000)/i.test(pwd)) score -= 25;

            var isCommon = COMMON_PASSWORDS.indexOf(lower) !== -1;
            if (isCommon) score -= 45;

            var wordHits = 0;
            for (var w = 0; w < COMMON_WORDS.length && wordHits < 2; w++) {
                if (lower.indexOf(COMMON_WORDS[w]) !== -1) {
                    score -= 20;
                    wordHits++;
                }
            }

            if (StrengthEstimator.hasSequenceRun(pwd)) score -= 15;
            if (/(19|20)\d{2}/.test(pwd) && len <= 12) score -= 8;

            score = Math.max(0, Math.min(100, Math.round(score)));

            /** @type {number} */
            var level;
            /** @type {StrengthLevelKey} */
            var levelKey;
            if (score < 30) {
                level = 0;
                levelKey = "veryWeak";
            } else if (score < 50) {
                level = 1;
                levelKey = "weak";
            } else if (score < 70) {
                level = 2;
                levelKey = "fair";
            } else if (score < 85) {
                level = 3;
                levelKey = "strong";
            } else {
                level = 4;
                levelKey = "veryStrong";
            }

            /** @type {number} */
            var bits;
            if (typeof opts.bits === "number" && Number.isFinite(opts.bits)) {
                bits = Math.max(0, Math.round(opts.bits));
            } else {
                bits = Math.round(len * Math.log2(EntropyCalculator.estimatePoolSize(pwd)));
            }

            return {
                score: score,
                level: level,
                levelKey: levelKey,
                bits: bits,
                isCommon: isCommon
            };
        }
    }

    /**
     * @param {string} pwd
     * @returns {number}
     */
    function estimatePoolSize(pwd) {
        return EntropyCalculator.estimatePoolSize(pwd);
    }

    /**
     * @param {unknown} pwd
     * @param {StrengthOptions | null | undefined} [options]
     * @returns {StrengthResult | null}
     */
    function evaluateStrength(pwd, options) {
        return new StrengthEstimator().evaluate(pwd, options);
    }

    return {
        CHARS: CHARS,
        SIMILAR: SIMILAR,
        LIMITS: LIMITS,
        AUTO_CLEAR_SECONDS: AUTO_CLEAR_SECONDS,
        DEFAULT_SETTINGS: DEFAULT_SETTINGS,
        MAX_RANDOM: MAX_RANDOM,
        secureRandomIndex: secureRandomIndex,
        shuffle: shuffle,
        getEnabledGroups: getEnabledGroups,
        buildPool: buildPool,
        generatePassword: generatePassword,
        generatePassphrase: generatePassphrase,
        generate: generate,
        getWordlist: getWordlist,
        estimatePoolSize: estimatePoolSize,
        evaluateStrength: evaluateStrength,
        classes: Object.freeze({
            SecureRandom: SecureRandom,
            CharsetPolicy: CharsetPolicy,
            EntropyCalculator: EntropyCalculator,
            PasswordGenerator: PasswordGenerator,
            PassphraseGenerator: PassphraseGenerator,
            StrengthEstimator: StrengthEstimator
        })
    };
});
