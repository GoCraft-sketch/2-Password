/* ============================================================
   2 Password — Shared core logic
   Used by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.PasswordCore = factory();
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    var CHARS = Object.freeze({
        upper:   "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
        lower:   "abcdefghijklmnopqrstuvwxyz",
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

    var AUTO_CLEAR_SECONDS = 60;
    var MAX_RANDOM = 0x100000000; // 2^32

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
    var COMMON_PASSWORDS = [
        "password", "password1", "password123", "password1234", "passw0rd", "p@ssw0rd", "p@ssword",
        "123456", "1234567", "12345678", "123456789", "1234567890", "12345", "1234", "12345678910",
        "111111", "1111111", "11111111", "000000", "0000000", "666666", "888888", "654321", "123321",
        "qwerty", "qwerty123", "qwertyuiop", "asdfgh", "asdfghjkl", "zxcvbnm", "qazwsx", "1q2w3e4r",
        "1qaz2wsx", "zaq12wsx", "q1w2e3r4", "abc123", "abcd1234", "abc12345", "a1b2c3",
        "letmein", "welcome", "welcome1", "admin", "admin123", "administrator", "root", "toor",
        "guest", "login", "master", "monkey", "dragon", "football", "baseball", "iloveyou",
        "sunshine", "princess", "trustno1", "starwars", "whatever", "superman", "batman", "freedom",
        "hello", "hello123", "changeme", "secret", "test", "test123", "user", "user123", "pass", "pass123",
        "mypassword", "mysecret", "access", "shadow", "michael", "jordan", "charlie", "donald",
        "كلمةالسر", "كلمةالمرور", "كلمةالسر123", "كلمةالمرور123", "محمد", "احمد", "أحمد", "محمود",
        "عبدالله", "الله", "مصر", "السعودية", "الرياض", "جدة", "اهلا", "أهلا", "مرحبا", "سري"
    ];

    // Common words penalized when they appear inside a password (longer than 3 characters)
    var COMMON_WORDS = [
        "password", "passw0rd", "admin", "welcome", "letmein", "qwerty", "asdf", "zxcv",
        "iloveyou", "sunshine", "princess", "football", "baseball", "dragon", "monkey", "master",
        "secret", "michael", "jordan", "charlie", "superman", "batman", "login", "guest",
        "كلمة", "السر", "المرور", "الله", "محمد", "احمد", "أحمد", "محمود", "عبدالله", "مصر"
    ];

    var SEQUENCES = [
        "abcdefghijklmnopqrstuvwxyz",
        "0123456789",
        "qwertyuiop",
        "asdfghjkl",
        "zxcvbnm",
        "1qaz2wsx",
        "zaq12wsx"
    ];

    /* ---------- Unbiased secure random selection ---------- */
    function resolveCrypto(cryptoImpl) {
        if (cryptoImpl) return cryptoImpl;
        if (typeof globalThis !== "undefined" && globalThis.crypto) return globalThis.crypto;
        return null;
    }

    function secureRandomIndex(max, cryptoImpl) {
        if (!(max > 0)) return 0;
        if (max === 1) return 0;

        var cryptoObj = resolveCrypto(cryptoImpl);
        if (!cryptoObj || typeof cryptoObj.getRandomValues !== "function") {
            throw new Error("Secure random generator is unavailable");
        }

        // Reject values beyond the largest multiple of max within 2^32 so the distribution is exactly uniform.
        var limit = Math.floor(MAX_RANDOM / max) * max;
        var buffer = new Uint32Array(1);
        var value;

        do {
            cryptoObj.getRandomValues(buffer);
            value = buffer[0];
        } while (value >= limit);

        return value % max;
    }

    /* ---------- Secure shuffle (Fisher-Yates) ---------- */
    function shuffle(list, cryptoImpl) {
        for (var i = list.length - 1; i > 0; i--) {
            var j = secureRandomIndex(i + 1, cryptoImpl);
            var temp = list[i];
            list[i] = list[j];
            list[j] = temp;
        }
        return list;
    }

    function clampInt(value, min, max, fallback) {
        var parsed = parseInt(value, 10);
        if (!isFinite(parsed)) parsed = fallback;
        return Math.max(min, Math.min(max, parsed));
    }

    function filterSimilar(chars) {
        var result = "";
        for (var i = 0; i < chars.length; i++) {
            if (SIMILAR.indexOf(chars[i]) === -1) result += chars[i];
        }
        return result;
    }

    function getEnabledGroups(options) {
        var opts = options || {};
        var groups = [];
        var exclude = Boolean(opts.excludeSimilar);
        var names = ["upper", "lower", "numbers", "symbols"];

        for (var i = 0; i < names.length; i++) {
            var name = names[i];
            if (!opts[name]) continue;
            var chars = exclude ? filterSimilar(CHARS[name]) : CHARS[name];
            if (chars.length > 0) groups.push({ name: name, chars: chars });
        }

        return groups;
    }

    function buildPool(options) {
        var groups = getEnabledGroups(options);
        var pool = "";
        for (var i = 0; i < groups.length; i++) pool += groups[i].chars;
        return pool;
    }

    /* ---------- Password generation ---------- */
    function generatePassword(options, cryptoImpl) {
        var opts = options || {};
        var length = clampInt(opts.length, LIMITS.minLength, LIMITS.maxLength, LIMITS.defaultLength);
        var groups = getEnabledGroups(opts);

        if (groups.length === 0) {
            return { error: "NO_CHARSET" };
        }

        var pool = "";
        for (var g = 0; g < groups.length; g++) pool += groups[g].chars;

        var chars = [];

        // Ensure at least one character from every enabled set (as far as the length allows).
        var required = shuffle(groups.slice(), cryptoImpl).slice(0, Math.min(groups.length, length));
        for (var r = 0; r < required.length; r++) {
            var groupChars = required[r].chars;
            chars.push(groupChars[secureRandomIndex(groupChars.length, cryptoImpl)]);
        }

        // The remaining characters are random from the combined set.
        while (chars.length < length) {
            chars.push(pool[secureRandomIndex(pool.length, cryptoImpl)]);
        }

        shuffle(chars, cryptoImpl);

        var password = chars.join("");
        var entropyBits = Math.round(length * Math.log2(pool.length));

        return {
            password: password,
            length: length,
            poolSize: pool.length,
            groupsUsed: groups.length,
            entropyBits: entropyBits
        };
    }

    function getWordlist(options) {
        if (options && Array.isArray(options.wordlist) && options.wordlist.length > 0) {
            return options.wordlist;
        }
        if (typeof globalThis !== "undefined" && Array.isArray(globalThis.TWO_PASSWORD_WORDS)) {
            return globalThis.TWO_PASSWORD_WORDS;
        }
        return null;
    }

    /* ---------- Passphrase generation (Diceware) ---------- */
    function generatePassphrase(options, cryptoImpl) {
        var opts = options || {};
        var wordCount = clampInt(opts.wordCount, LIMITS.minWords, LIMITS.maxWords, LIMITS.defaultWords);
        var list = getWordlist(opts);

        if (!list || list.length < 100) {
            return { error: "NO_WORDLIST" };
        }

        var separator = typeof opts.separator === "string" && opts.separator.length > 0 ? opts.separator : "-";
        var words = [];
        for (var i = 0; i < wordCount; i++) {
            words.push(list[secureRandomIndex(list.length, cryptoImpl)]);
        }

        var phrase = words.join(separator);
        var entropyBits = Math.round(wordCount * Math.log2(list.length));

        return {
            password: phrase,
            words: wordCount,
            wordlistSize: list.length,
            entropyBits: entropyBits
        };
    }

    function generate(options, cryptoImpl) {
        var opts = options || {};
        return opts.mode === "passphrase"
            ? generatePassphrase(opts, cryptoImpl)
            : generatePassword(opts, cryptoImpl);
    }

    /* ---------- Strength evaluation ---------- */
    function estimatePoolSize(pwd) {
        var pool = 0;
        if (/[a-z]/.test(pwd)) pool += 26;
        if (/[A-Z]/.test(pwd)) pool += 26;
        if (/[0-9]/.test(pwd)) pool += 10;
        if (/[\u0600-\u06FF]/.test(pwd)) pool += 28;
        if (/[^A-Za-z0-9\u0600-\u06FF\s]/.test(pwd)) pool += CHARS.symbols.length;
        if (/\s/.test(pwd)) pool += 1;
        return Math.max(pool, 1);
    }

    function hasSequenceRun(pwd) {
        var lower = pwd.toLowerCase();
        for (var s = 0; s < SEQUENCES.length; s++) {
            var seq = SEQUENCES[s];
            var reversed = seq.split("").reverse().join("");
            for (var i = 0; i + 4 <= seq.length; i++) {
                var part = seq.slice(i, i + 4);
                if (lower.indexOf(part) !== -1) return true;
                if (lower.indexOf(part.split("").reverse().join("")) !== -1) return true;
            }
            // Also check the full reversed sequence
            if (reversed.length >= 4 && lower.indexOf(reversed.slice(0, 4)) !== -1) return true;
        }
        return false;
    }

    function evaluateStrength(pwd, options) {
        if (typeof pwd !== "string" || pwd.length === 0) return null;

        var opts = options || {};
        var len = pwd.length;
        var lower = pwd.toLowerCase();
        var score = 0;

        // Length
        if (len >= 8)  score += 10;
        if (len >= 12) score += 15;
        if (len >= 16) score += 15;
        if (len >= 24) score += 15;
        if (len >= 32) score += 10;
        if (len >= 48) score += 10;
        if (len >= 60) score += 5;

        // Character-set variety
        var hasUpper  = /[A-Z]/.test(pwd);
        var hasLower  = /[a-z]/.test(pwd);
        var hasNumber = /[0-9]/.test(pwd);
        // Treat every character that is not a Latin letter, digit, Arabic letter, or space as a symbol.
        var hasSymbol = /[^A-Za-z0-9\u0600-\u06FF\s]/.test(pwd);

        if (hasUpper)  score += 8;
        if (hasLower)  score += 8;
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

        if (hasSequenceRun(pwd)) score -= 15;
        if (/(19|20)\d{2}/.test(pwd) && len <= 12) score -= 8;

        score = Math.max(0, Math.min(100, Math.round(score)));

        var level;
        var levelKey;
        if (score < 30) {
            level = 0; levelKey = "veryWeak";
        } else if (score < 50) {
            level = 1; levelKey = "weak";
        } else if (score < 70) {
            level = 2; levelKey = "fair";
        } else if (score < 85) {
            level = 3; levelKey = "strong";
        } else {
            level = 4; levelKey = "veryStrong";
        }

        var bits;
        if (Number.isFinite(opts.bits)) {
            bits = Math.max(0, Math.round(opts.bits));
        } else {
            bits = Math.round(len * Math.log2(estimatePoolSize(pwd)));
        }

        return {
            score: score,
            level: level,
            levelKey: levelKey,
            bits: bits,
            isCommon: isCommon
        };
    }

    return {
        CHARS: CHARS,
        SIMILAR: SIMILAR,
        LIMITS: LIMITS,
        AUTO_CLEAR_SECONDS: AUTO_CLEAR_SECONDS,
        DEFAULT_SETTINGS: DEFAULT_SETTINGS,
        secureRandomIndex: secureRandomIndex,
        shuffle: shuffle,
        getEnabledGroups: getEnabledGroups,
        buildPool: buildPool,
        generatePassword: generatePassword,
        generatePassphrase: generatePassphrase,
        generate: generate,
        estimatePoolSize: estimatePoolSize,
        evaluateStrength: evaluateStrength
    };
});
