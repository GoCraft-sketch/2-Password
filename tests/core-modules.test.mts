import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

const Core = require("../src/core.js");
const constants = require("../src/core/constants.js");
const secureRandom = require("../src/core/secure-random.js");
const charsetPolicy = require("../src/core/charset-policy.js");
const entropyCalculator = require("../src/core/entropy-calculator.js");
const passwordGenerator = require("../src/core/password-generator.js");
const passphraseGenerator = require("../src/core/passphrase-generator.js");
const strengthEstimator = require("../src/core/strength-estimator.js");
const wordlist = require("../src/wordlist.js");

const CORE_MODULES = [
    "core/constants.js",
    "core/secure-random.js",
    "core/charset-policy.js",
    "core/entropy-calculator.js",
    "core/password-generator.js",
    "core/passphrase-generator.js",
    "core/strength-estimator.js"
];

/** Deterministic byte source for reproducible generator checks. */
function createCountingCrypto() {
    let counter = 0;
    return {
        getRandomValues(buffer: Uint32Array) {
            for (let i = 0; i < buffer.length; i++) {
                counter = (counter * 1103515245 + 12345) & 0x7fffffff;
                buffer[i] = counter % 256;
            }
            return buffer;
        }
    };
}

test("src/core modules are focused UMD files with their own Node.js exports", () => {
    for (const relative of CORE_MODULES) {
        const file = path.join(root, "src", ...relative.split("/"));
        assert.ok(fs.existsSync(file), `missing core module ${relative}`);
        const source = fs.readFileSync(file, "utf8");
        assert.match(source, /typeof module === "object" && module\.exports/, `${relative} must keep the CommonJS branch`);
        assert.doesNotMatch(source, /require\(["']electron["']\)/, `${relative} must stay runtime-independent`);
        assert.doesNotMatch(source, /document\.|window\./, `${relative} must stay DOM-independent`);
    }

    assert.equal(typeof constants.clampInt, "function");
    assert.equal(typeof secureRandom.secureRandomIndex, "function");
    assert.equal(typeof charsetPolicy.buildPool, "function");
    assert.equal(typeof entropyCalculator.EntropyCalculator.forPassword, "function");
    assert.equal(typeof passwordGenerator.PasswordGenerator, "function");
    assert.equal(typeof passphraseGenerator.PassphraseGenerator, "function");
    assert.equal(typeof strengthEstimator.StrengthEstimator, "function");
});

test("src/core.js is a facade that composes the extracted core modules", () => {
    assert.equal(Core.classes.SecureRandom, secureRandom.SecureRandom);
    assert.equal(Core.classes.CharsetPolicy, charsetPolicy.CharsetPolicy);
    assert.equal(Core.classes.EntropyCalculator, entropyCalculator.EntropyCalculator);
    assert.equal(Core.classes.PasswordGenerator, passwordGenerator.PasswordGenerator);
    assert.equal(Core.classes.PassphraseGenerator, passphraseGenerator.PassphraseGenerator);
    assert.equal(Core.classes.StrengthEstimator, strengthEstimator.StrengthEstimator);
    assert.ok(Object.isFrozen(Core.classes));

    // Functional exports are the same references as the module functions.
    assert.equal(Core.secureRandomIndex, secureRandom.secureRandomIndex);
    assert.equal(Core.shuffle, secureRandom.shuffle);
    assert.equal(Core.buildPool, charsetPolicy.buildPool);
    assert.equal(Core.getEnabledGroups, charsetPolicy.getEnabledGroups);
    assert.equal(Core.CHARS, constants.CHARS);
    assert.equal(Core.SIMILAR, constants.SIMILAR);
    assert.equal(Core.LIMITS, constants.LIMITS);
    assert.equal(Core.DEFAULT_SETTINGS, constants.DEFAULT_SETTINGS);
    assert.equal(Core.AUTO_CLEAR_SECONDS, constants.AUTO_CLEAR_SECONDS);
    assert.equal(Core.MAX_RANDOM, constants.MAX_RANDOM);
});

test("extracted generators and estimators behave identically through the facade", () => {
    const cryptoImpl = createCountingCrypto();
    const directPassword = new passwordGenerator.PasswordGenerator(cryptoImpl).generate({
        length: 20,
        upper: true,
        lower: true,
        numbers: true,
        symbols: true,
        excludeSimilar: true
    });
    const facadePassword = Core.generatePassword(
        { length: 20, upper: true, lower: true, numbers: true, symbols: true, excludeSimilar: true },
        createCountingCrypto()
    );
    assert.deepEqual(facadePassword, directPassword);
    assert.equal(facadePassword.length, 20);
    assert.equal(facadePassword.password.length, 20);
    assert.ok(![...facadePassword.password].some((char) => Core.SIMILAR.includes(char)));

    const directWords = passphraseGenerator.PassphraseGenerator.resolveWordlist({ wordlist });
    assert.equal(directWords, wordlist);
    const directPassphrase = new passphraseGenerator.PassphraseGenerator(createCountingCrypto()).generate({
        wordCount: 6,
        separator: "-",
        wordlist
    });
    const facadePassphrase = Core.generatePassphrase({ wordCount: 6, separator: "-", wordlist }, createCountingCrypto());
    assert.deepEqual(facadePassphrase, directPassphrase);
    assert.equal(facadePassphrase.password.split("-").length, 6);
    assert.equal(facadePassphrase.entropyBits, entropyCalculator.EntropyCalculator.forPassphrase(6, 7776));
    assert.equal(Core.generate({ mode: "passphrase", wordCount: 4, wordlist }).words, 4);
    assert.equal(Core.generate({ mode: "password", length: 16, upper: true, lower: true, numbers: true, symbols: false }).length, 16);

    assert.equal(Core.estimatePoolSize("Abc123!"), entropyCalculator.EntropyCalculator.estimatePoolSize("Abc123!"));
    assert.equal(entropyCalculator.EntropyCalculator.forPassword(12, 94), Math.round(12 * Math.log2(94)));
    assert.deepEqual(Core.evaluateStrength("password"), new strengthEstimator.StrengthEstimator().evaluate("password"));
    assert.equal(Core.evaluateStrength("password").isCommon, true);
    assert.equal(typeof strengthEstimator.StrengthEstimator.hasSequenceRun("abcdef"), "boolean");
});

test("core modules keep their browser globals and load in the exact src/index.html script order", () => {
    const html = fs.readFileSync(path.join(root, "src", "index.html"), "utf8");
    const scriptSrcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((match) => match[1]);

    for (const relative of CORE_MODULES) {
        const index = scriptSrcs.indexOf(relative);
        assert.ok(index !== -1, `src/index.html must load ${relative}`);
        assert.ok(index < scriptSrcs.indexOf("core.js"), `src/index.html must load ${relative} before the core.js facade`);
    }
    assert.ok(scriptSrcs.indexOf("wordlist.js") < scriptSrcs.indexOf("core.js"), "wordlist.js must load before core.js");

    // The real browser-global execution is asserted in tests/desktop.e2e.mjs inside Electron.
    // Here we verify the UMD browser branches exist and publish the expected globals in order.
    const browserGlobals = new Map([
        ["wordlist.js", "TWO_PASSWORD_WORDS"],
        ["core/constants.js", "PasswordCoreConstants"],
        ["core/secure-random.js", "PasswordCoreSecureRandom"],
        ["core/charset-policy.js", "PasswordCoreCharsetPolicy"],
        ["core/entropy-calculator.js", "PasswordCoreEntropyCalculator"],
        ["core/password-generator.js", "PasswordCorePasswordGenerator"],
        ["core/passphrase-generator.js", "PasswordCorePassphraseGenerator"],
        ["core/strength-estimator.js", "PasswordCoreStrengthEstimator"],
        ["core.js", "PasswordCore"]
    ]);
    for (const [relative, globalName] of browserGlobals) {
        const source = fs.readFileSync(path.join(root, "src", ...relative.split("/")), "utf8");
        assert.match(source, new RegExp(`\\.${globalName}\\s*=`), `${relative} must publish the browser global ${globalName}`);
    }
});

test("focused core modules keep the charset policy and strength estimator contracts", () => {
    const groups = charsetPolicy.CharsetPolicy.enabledGroups({ upper: false, lower: true, numbers: false, symbols: false });
    assert.equal(groups.length, 1);
    assert.equal(charsetPolicy.CharsetPolicy.buildPool({ upper: false, lower: true, numbers: false, symbols: false }).length, 26);
    assert.equal(entropyCalculator.EntropyCalculator.estimatePoolSize(""), 1);
    assert.equal(Core.evaluateStrength(null), null);
    assert.equal(Core.evaluateStrength(""), null);
    const result = Core.evaluateStrength("Tr0ub4dor&3");
    assert.ok(result && typeof result.bits === "number" && typeof result.score === "number" && typeof result.levelKey === "string");
});

test("clampInt rejects trailing junk and non-numeric input", () => {
    assert.equal(constants.clampInt("20abc", 1, 60, 16), 16);
    assert.equal(constants.clampInt(" 24 ", 1, 60, 16), 24);
    assert.equal(constants.clampInt(24.9, 1, 60, 16), 24);
    assert.equal(constants.clampInt(Number.NaN, 1, 60, 16), 16);
    assert.equal(constants.clampInt(Infinity, 1, 60, 16), 16);
    assert.equal(constants.clampInt(null, 1, 60, 16), 16);
    assert.equal(constants.clampInt("999", 1, 60, 16), 60);
    assert.equal(constants.clampInt("1", 1, 60, 16), 1);
});

test("PassphraseGenerator rejects wordlists with empty or non-string entries", () => {
    const valid = Array.from({ length: 120 }, (_, index) => `word${index}`);
    assert.equal(passphraseGenerator.PassphraseGenerator.isValidWordlist(valid), true);
    assert.equal(passphraseGenerator.PassphraseGenerator.isValidWordlist(["a", ""]), false);
    assert.equal(passphraseGenerator.PassphraseGenerator.isValidWordlist(["a", 42]), false);

    assert.deepEqual(Core.generatePassphrase({ wordCount: 4, wordlist: ["too", "short"] }), { error: "NO_WORDLIST" });

    const withEmpty = valid.slice();
    withEmpty[5] = "";
    assert.deepEqual(Core.generatePassphrase({ wordCount: 4, wordlist: withEmpty }), { error: "NO_WORDLIST" });

    const withNonString: unknown[] = valid.slice();
    withNonString[3] = 42;
    assert.deepEqual(Core.generatePassphrase({ wordCount: 4, wordlist: withNonString }), { error: "NO_WORDLIST" });

    const generated = Core.generatePassphrase({ wordCount: 4, wordlist: valid });
    assert.equal(typeof generated.password, "string");
    assert.equal(generated.words, 4);
});
