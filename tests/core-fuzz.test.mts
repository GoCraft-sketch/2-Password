import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Core = require("../src/core.js");
const words = require("../src/wordlist.js");

/** Small deterministic PRNG used only to generate diverse test inputs. */
function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function randomInt(rand: () => number, min: number, max: number): number {
    return min + Math.floor(rand() * (max - min + 1));
}

function pick<T>(rand: () => number, list: readonly T[]): T {
    return list[randomInt(rand, 0, list.length - 1)];
}

test("core exposes OOP classes and the functional facade stays compatible", () => {
    const { SecureRandom, CharsetPolicy, EntropyCalculator, PasswordGenerator, PassphraseGenerator, StrengthEstimator } = Core.classes;
    for (const Type of [SecureRandom, CharsetPolicy, EntropyCalculator, PasswordGenerator, PassphraseGenerator, StrengthEstimator]) {
        assert.equal(typeof Type, "function");
    }
    assert.equal(typeof SecureRandom.prototype.nextIndex, "function");
    assert.equal(typeof PasswordGenerator.prototype.generate, "function");

    const viaClass = new PasswordGenerator().generate({ length: 20, upper: true, lower: true, numbers: true, symbols: true });
    assert.equal(viaClass.password.length, 20);
    assert.equal(viaClass.poolSize, Core.buildPool({ upper: true, lower: true, numbers: true, symbols: true }).length);
    assert.equal(CharsetPolicy.filterSimilar("lI1O0o5S8B2Z6GabcXYZ019"), "abcXY9");
});

test("secureRandomIndex rejects invalid bounds instead of looping or biasing", () => {
    for (const invalid of [-1, -0.5, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 2.5, Core.MAX_RANDOM + 1, "3", null, undefined]) {
        assert.throws(() => Core.secureRandomIndex(invalid), RangeError, `max=${String(invalid)}`);
    }
    assert.equal(
        Core.secureRandomIndex(0, {
            getRandomValues() {
                throw new Error("must not be called");
            }
        }),
        0
    );
    assert.equal(
        Core.secureRandomIndex(1, {
            getRandomValues() {
                throw new Error("must not be called");
            }
        }),
        0
    );
    assert.throws(() => Core.secureRandomIndex(10, {}), /Secure random generator is unavailable/);

    for (let i = 0; i < 200; i++) {
        const value = Core.secureRandomIndex(37);
        assert.ok(Number.isInteger(value) && value >= 0 && value < 37);
    }
});

test("shuffle handles empty and single-element lists and always returns a permutation", () => {
    assert.deepEqual(Core.shuffle([]), []);
    assert.deepEqual(Core.shuffle([42]), [42]);

    const rand = mulberry32(0xc0ffee);
    for (let round = 0; round < 50; round++) {
        const input = Array.from({ length: randomInt(rand, 2, 40) }, (_, index) => index);
        const result = Core.shuffle(input.slice());
        assert.deepEqual(
            result.slice().sort((a: number, b: number) => a - b),
            input
        );
    }
});

test("property: generated passwords satisfy length, pool, class-coverage and entropy invariants", () => {
    const rand = mulberry32(0x5eed1234);
    const groups = ["upper", "lower", "numbers", "symbols"];

    for (let round = 0; round < 400; round++) {
        const options: { length: number; excludeSimilar: boolean; [group: string]: number | boolean } = {
            length: randomInt(rand, -5, 80),
            excludeSimilar: rand() < 0.5
        };
        for (const group of groups) options[group] = rand() < 0.55;

        const expectedGroups: Array<{ name: string; chars: string }> = Core.getEnabledGroups(options);
        const result = Core.generatePassword(options);

        if (expectedGroups.length === 0) {
            assert.deepEqual(result, { error: "NO_CHARSET" });
            continue;
        }

        const expectedLength = Math.max(Core.LIMITS.minLength, Math.min(Core.LIMITS.maxLength, options.length as number));
        const expectedPool = expectedGroups.map((group) => group.chars).join("");
        assert.equal(result.error, undefined);
        assert.equal(result.length, expectedLength);
        assert.equal(result.password.length, expectedLength);
        assert.equal(result.poolSize, expectedPool.length);
        assert.equal(result.groupsUsed, expectedGroups.length);
        assert.equal(result.entropyBits, Math.round(expectedLength * Math.log2(expectedPool.length)));

        for (const ch of result.password) {
            assert.ok(expectedPool.includes(ch), `character ${JSON.stringify(ch)} is outside the configured pool`);
        }

        if (expectedLength >= expectedGroups.length) {
            for (const group of expectedGroups) {
                assert.ok(
                    [...result.password].some((ch) => group.chars.includes(ch)),
                    `missing required group ${group.name}`
                );
            }
        }
        if (options.excludeSimilar) {
            assert.doesNotMatch(result.password, /[lI1O0o5S8B2Z6G]/);
        }
    }
});

test("property: generated passphrases use only dictionary words and clamp word count", () => {
    const rand = mulberry32(0xd1ce);
    const separators = ["-", " ", ".", "_", "::"];

    for (let round = 0; round < 250; round++) {
        const wordCount = randomInt(rand, -2, 14);
        const separator = pick(rand, separators);
        // Keep separators unambiguous: the full EFF list contains a few hyphenated words.
        const list = (rand() < 0.5 ? (words as string[]) : (words as string[]).slice(0, 200)).filter((word) => !word.includes(separator));
        const result = Core.generatePassphrase({ wordCount, separator, wordlist: list });

        const expectedWords = Math.max(Core.LIMITS.minWords, Math.min(Core.LIMITS.maxWords, wordCount));
        const parts = result.password.split(separator);
        assert.equal(result.words, expectedWords);
        assert.equal(parts.length, expectedWords);
        assert.equal(result.wordlistSize, list.length);
        assert.equal(result.entropyBits, Math.round(expectedWords * Math.log2(list.length)));
        for (const part of parts) assert.ok(list.includes(part));
    }

    assert.deepEqual(Core.generatePassphrase({ wordCount: 5, wordlist: ["too", "short"] }), { error: "NO_WORDLIST" });
});

test("property: evaluateStrength is total, bounded and side-effect free for arbitrary input", () => {
    const rand = mulberry32(0xface);
    const alphabet = [
        ..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
        "!",
        "@",
        "#",
        "$",
        "%",
        "^",
        "&",
        "*",
        "(",
        ")",
        "-",
        "_",
        "=",
        "+",
        " ",
        "\t",
        "ا",
        "ب",
        "ت",
        "ث",
        "ج",
        "ح",
        "خ",
        "ع",
        "م",
        "😀",
        "🚀",
        "\u0000",
        "\u202e"
    ];
    const levels = new Set(["veryWeak", "weak", "fair", "strong", "veryStrong"]);

    for (let round = 0; round < 400; round++) {
        const length = randomInt(rand, 1, 180);
        let sample = "";
        for (let i = 0; i < length; i++) sample += pick(rand, alphabet);

        const result = Core.evaluateStrength(sample);
        assert.ok(Number.isInteger(result.score) && result.score >= 0 && result.score <= 100);
        assert.ok(Number.isInteger(result.level) && result.level >= 0 && result.level <= 4);
        assert.ok(levels.has(result.levelKey));
        assert.ok(Number.isInteger(result.bits) && result.bits >= 0);
        assert.equal(typeof result.isCommon, "boolean");
    }

    assert.equal(Core.evaluateStrength(undefined), null);
    assert.equal(Core.evaluateStrength(12345), null);
    assert.equal(Core.evaluateStrength({}), null);
    assert.equal(Core.evaluateStrength("anything", { bits: -10 }).bits, 0);
    assert.equal(Core.evaluateStrength("anything", { bits: 12.6 }).bits, 13);
    assert.equal(Core.evaluateStrength("anything", { bits: Number.NaN }).bits >= 0, true);

    // Very long input must still produce a bounded result without throwing.
    const longResult = Core.evaluateStrength("Ab1!".repeat(25000));
    assert.ok(longResult.score >= 0 && longResult.score <= 100);
    assert.ok(longResult.bits > 0);
});

test("estimatePoolSize stays sensible for Unicode, symbols and whitespace", () => {
    for (const sample of ["", "a", "A", "1", "ا", "😀", " ", "aA1! ا", "🙂🙃"]) {
        const size = Core.estimatePoolSize(sample);
        assert.ok(Number.isInteger(size) && size >= 1, `pool size for ${JSON.stringify(sample)}`);
    }
});
