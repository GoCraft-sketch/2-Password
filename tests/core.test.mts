import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Core = require("../src/core.js");
const words = require("../src/wordlist.js");

test("wordlist contains the full EFF 7776-word list without duplicates", () => {
    assert.equal(words.length, 7776);
    assert.equal(new Set(words).size, 7776);
    for (const word of words) {
        assert.match(word, /^[a-z-]+$/);
        assert.ok(word.length >= 3);
    }
    assert.equal(words[0], "abacus");
    assert.equal(words[words.length - 1], "zoom");
});

test("secureRandomIndex rejects out-of-range values (unbiased)", () => {
    const calls: number[] = [];
    const fakeCrypto = {
        getRandomValues(buffer: Uint32Array) {
            // max = 3 → limit = floor(2^32 / 3) * 3 = 4294967295
            // The first value 4294967295 is rejected (>= limit), and the second value 5 is accepted -> 5 % 3 = 2
            buffer[0] = calls.length === 0 ? 4294967295 : 5;
            calls.push(buffer[0]);
        }
    };
    assert.equal(Core.secureRandomIndex(3, fakeCrypto), 2);
    assert.deepEqual(calls, [4294967295, 5]);
    assert.equal(Core.secureRandomIndex(1, fakeCrypto), 0);
    assert.equal(Core.secureRandomIndex(0, fakeCrypto), 0);
});

test("shuffle returns a Fisher–Yates permutation of the input", () => {
    const list = [1, 2, 3, 4, 5, 6, 7, 8];
    const result = Core.shuffle(list.slice());
    assert.deepEqual(
        result.slice().sort((a: number, b: number) => a - b),
        [1, 2, 3, 4, 5, 6, 7, 8]
    );
    assert.equal(new Set(result).size, 8);
});

test("generatePassword guarantees at least one character from each enabled class", () => {
    const options = { length: 12, upper: true, lower: true, numbers: true, symbols: true };
    for (let i = 0; i < 250; i++) {
        const result = Core.generatePassword(options);
        assert.equal(result.password.length, 12);
        assert.match(result.password, /[A-Z]/);
        assert.match(result.password, /[a-z]/);
        assert.match(result.password, /[0-9]/);
        assert.match(result.password, /[^A-Za-z0-9]/);
    }
});

test("generatePassword works when length is shorter than the number of enabled classes", () => {
    const options = { length: 2, upper: true, lower: true, numbers: true, symbols: true };
    for (let i = 0; i < 50; i++) {
        const result = Core.generatePassword(options);
        assert.equal(result.password.length, 2);
        assert.ok(!result.error);
    }
});

test("generatePassword excludes similar characters across the widest set", () => {
    const options = {
        length: 60,
        upper: true,
        lower: true,
        numbers: true,
        symbols: true,
        excludeSimilar: true
    };
    const similar = new Set(Core.SIMILAR.split(""));
    assert.equal(Core.SIMILAR, "lI1O0o5S8B2Z6G");

    for (let i = 0; i < 60; i++) {
        const { password } = Core.generatePassword(options);
        for (const ch of password) {
            assert.ok(!similar.has(ch), `unexpected similar character ${ch}`);
        }
    }
});

test("generatePassword clamps length and reports entropy bits", () => {
    const short = Core.generatePassword({ length: 0, upper: true, lower: false, numbers: false, symbols: false });
    assert.equal(short.password.length, 1);
    assert.equal(short.poolSize, 26);
    assert.equal(short.entropyBits, Math.round(1 * Math.log2(26)));

    const long = Core.generatePassword({ length: 999, upper: true, lower: true, numbers: true, symbols: true });
    assert.equal(long.password.length, 60);
    const poolSize = 26 + 26 + 10 + "!@#$%^&*()-_=+[]{};:,.<>?/|~".length;
    assert.equal(long.poolSize, poolSize);
    assert.equal(long.entropyBits, Math.round(60 * Math.log2(poolSize)));
});

test("generatePassword reports NO_CHARSET when no class is enabled", () => {
    const result = Core.generatePassword({ upper: false, lower: false, numbers: false, symbols: false });
    assert.deepEqual(result, { error: "NO_CHARSET" });
});

test("generatePassphrase uses the EFF wordlist, separator, and 12.9 bits per word", () => {
    const result = Core.generatePassphrase({ wordCount: 6, separator: "-", wordlist: words });
    assert.ok(!result.error);
    assert.equal(result.words, 6);
    assert.equal(result.wordlistSize, 7776);
    const parts = result.password.split("-");
    assert.equal(parts.length, 6);
    for (const part of parts) assert.ok(words.includes(part));
    assert.equal(result.entropyBits, Math.round(6 * Math.log2(7776))); // 78

    const spaced = Core.generatePassphrase({ wordCount: 4, separator: " ", wordlist: words });
    assert.equal(spaced.password.split(" ").length, 4);

    const low = Core.generatePassphrase({ wordCount: 1, wordlist: words });
    assert.equal(low.words, 3);
    const high = Core.generatePassphrase({ wordCount: 99, wordlist: words });
    assert.equal(high.words, 10);
});

test("generatePassphrase reports NO_WORDLIST when the wordlist is unavailable", () => {
    const globals = globalThis as typeof globalThis & { TWO_PASSWORD_WORDS?: string[] };
    const saved = globals.TWO_PASSWORD_WORDS;
    try {
        delete globals.TWO_PASSWORD_WORDS;
        assert.deepEqual(Core.generatePassphrase({ wordCount: 5 }), { error: "NO_WORDLIST" });
    } finally {
        globals.TWO_PASSWORD_WORDS = saved;
    }
});

test("generate dispatches by mode", () => {
    const pwd = Core.generate({ mode: "password", length: 10, upper: true, lower: true, numbers: true, symbols: false });
    assert.equal(pwd.password.length, 10);
    assert.equal(pwd.words, undefined);

    const phrase = Core.generate({ mode: "passphrase", wordCount: 5, separator: ".", wordlist: words });
    assert.equal(phrase.words, 5);
    assert.equal(phrase.password.split(".").length, 5);
});

test("evaluateStrength flags common and weak passwords", () => {
    assert.equal(Core.evaluateStrength(""), null);
    assert.equal(Core.evaluateStrength(null), null);

    for (const weak of ["password", "123456", "qwerty", "كلمة السر".replace(" ", ""), "aaaaaaaa", "abc123"]) {
        const result = Core.evaluateStrength(weak);
        assert.ok(result.score < 30, `${weak} should be very weak, got ${result.score}`);
        assert.equal(result.levelKey, "veryWeak", weak);
    }
    assert.equal(Core.evaluateStrength("password").isCommon, true);

    // Scoring intentionally penalizes repeated-character and similar patterns, so a randomly
    // generated password can legitimately score below "very strong". Use a deterministic
    // mixed sample for the score assertion and check generated output invariants separately.
    const random = Core.generatePassword({ length: 20, upper: true, lower: true, numbers: true, symbols: true });
    assert.equal(random.password.length, 20);
    assert.ok(random.entropyBits > 0);
    const strong = Core.evaluateStrength("K9#mQ2vT7!xR4@zP8&wa", { bits: random.entropyBits });
    assert.ok(strong.score >= 85, `expected very strong score, got ${strong.score}`);
    assert.equal(strong.levelKey, "veryStrong");
    assert.equal(strong.bits, random.entropyBits);

    const passphrase = Core.generatePassphrase({ wordCount: 8, separator: "-", wordlist: words });
    const evaluated = Core.evaluateStrength(passphrase.password, { bits: passphrase.entropyBits });
    assert.equal(evaluated.bits, passphrase.entropyBits);
    assert.ok(evaluated.score >= 60);

    for (const sample of ["Abc123!@#xyz", "P@ssw0rd2024", "correct horse battery staple", "مرحبا123"]) {
        const r = Core.evaluateStrength(sample);
        assert.ok(r.score >= 0 && r.score <= 100);
        assert.ok(r.level >= 0 && r.level <= 4);
        assert.equal(typeof r.levelKey, "string");
    }
});

test("estimatePoolSize accounts for Latin, Arabic, digits, symbols and spaces", () => {
    assert.equal(Core.estimatePoolSize("Aa1!"), 26 + 26 + 10 + "!@#$%^&*()-_=+[]{};:,.<>?/|~".length);
    assert.equal(Core.estimatePoolSize("مرحبا"), 28);
    assert.ok(Core.estimatePoolSize("مرحبا 123") > 28);
});
