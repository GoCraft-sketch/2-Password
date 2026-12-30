import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
    LIMITS,
    DEFAULT_SETTINGS,
    MAX_SETTINGS_BYTES,
    sanitizeSettings,
    sanitizeBounds,
    SettingsStore,
    createSettingsStore
} = require("../settings-store.js");

function tempDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), "twopassword-settings-"));
}

test("sanitizeSettings applies defaults for invalid input", () => {
    const result = sanitizeSettings(null);
    assert.deepEqual(result, { ...DEFAULT_SETTINGS });

    const garbage = sanitizeSettings({
        language: "xx",
        theme: "neon",
        mode: "pin",
        length: "abc",
        wordCount: null,
        separator: "|",
        upper: "yes",
        batchCount: 7,
        windowBounds: { x: 1, y: 2, width: 10, height: 10 }
    });
    assert.equal(garbage.language, "ar");
    assert.equal(garbage.theme, "system");
    assert.equal(garbage.mode, "password");
    assert.equal(garbage.length, 16);
    assert.equal(garbage.wordCount, 6);
    assert.equal(garbage.separator, "-");
    assert.equal(garbage.upper, true);
    assert.equal(garbage.batchCount, 1);
    assert.equal(garbage.windowBounds, null);
});

test("sanitizeSettings clamps ranges and accepts valid values", () => {
    assert.equal(sanitizeSettings({ length: 0 }).length, LIMITS.minLength);
    assert.equal(sanitizeSettings({ length: 500 }).length, LIMITS.maxLength);
    assert.equal(sanitizeSettings({ wordCount: 1 }).wordCount, LIMITS.minWords);
    assert.equal(sanitizeSettings({ wordCount: 50 }).wordCount, LIMITS.maxWords);

    const valid = {
        language: "en",
        theme: "dark",
        mode: "passphrase",
        length: 24,
        wordCount: 8,
        separator: " ",
        upper: false,
        lower: true,
        numbers: false,
        symbols: true,
        excludeSimilar: true,
        batchCount: 10,
        autoClear: false,
        history: true,
        windowBounds: { x: 100, y: 120, width: 800, height: 900, maximized: true }
    };
    assert.deepEqual(sanitizeSettings(valid), valid);
});

test("sanitizeSettings accepts all 10 supported languages", () => {
    const expected = ["ar", "en", "zh", "de", "tr", "fr", "ar-TN", "es", "hi", "eo"];
    assert.deepEqual([...LIMITS.languages], expected);
    for (const language of expected) {
        assert.equal(sanitizeSettings({ language }).language, language);
    }
    assert.equal(sanitizeSettings({ language: "fr-CA" }).language, "ar");
    assert.equal(sanitizeSettings({ language: "tn" }).language, "ar");
});

test("sanitizeBounds rejects off-screen or too-small rectangles", () => {
    assert.equal(sanitizeBounds(null), null);
    assert.equal(sanitizeBounds({ x: 0, y: 0, width: 100, height: 100 }), null);
    assert.equal(sanitizeBounds({ x: "a", y: 0, width: 800, height: 700 }), null);
    assert.deepEqual(sanitizeBounds({ x: 10.4, y: 20.6, width: 800, height: 700 }), {
        x: 10,
        y: 21,
        width: 800,
        height: 700,
        maximized: false
    });
});

test("sanitizeBounds only accepts real finite numbers, never coercible values", () => {
    assert.equal(sanitizeBounds({ x: true, y: 0, width: 800, height: 700 }), null);
    assert.equal(sanitizeBounds({ x: null, y: 0, width: 800, height: 700 }), null);
    assert.equal(sanitizeBounds({ x: "", y: 0, width: 800, height: 700 }), null);
    assert.equal(sanitizeBounds({ x: "10", y: 0, width: 800, height: 700 }), null);
    assert.equal(sanitizeBounds({ x: 0, y: 0, width: "800", height: "700" }), null);
    assert.equal(sanitizeBounds({ x: Number.NaN, y: 0, width: 800, height: 700 }), null);
    assert.equal(sanitizeBounds({ x: 0, y: 0, width: Infinity, height: 700 }), null);
    assert.equal(sanitizeBounds({ x: 0, y: 0, width: 800, height: 700, maximized: "yes" })!.maximized, false);
});

test("sanitizeSettings rejects trailing junk and respects custom defaults for mode", () => {
    assert.equal(sanitizeSettings({ length: "20abc" }).length, DEFAULT_SETTINGS.length);
    assert.equal(sanitizeSettings({ wordCount: "8xyz" }).wordCount, DEFAULT_SETTINGS.wordCount);
    assert.equal(sanitizeSettings({ batchCount: "10abc" }).batchCount, DEFAULT_SETTINGS.batchCount);
    assert.equal(sanitizeSettings({ length: "24.9" }).length, DEFAULT_SETTINGS.length);
    assert.equal(sanitizeSettings({ length: Infinity }).length, DEFAULT_SETTINGS.length);
    assert.equal(sanitizeSettings({ length: Number.NaN }).length, DEFAULT_SETTINGS.length);
    assert.equal(sanitizeSettings({ length: " 24 " }).length, 24);
    assert.equal(sanitizeSettings({ wordCount: "7" }).wordCount, 7);
    assert.equal(sanitizeSettings({ batchCount: "10" }).batchCount, 10);

    const passphraseDefaults = { ...DEFAULT_SETTINGS, mode: "passphrase" };
    assert.equal(sanitizeSettings({}, passphraseDefaults).mode, "passphrase");
    assert.equal(sanitizeSettings({ mode: "password" }, passphraseDefaults).mode, "password");
    assert.equal(sanitizeSettings({ mode: "pin" }, passphraseDefaults).mode, "passphrase");
});

test("settings store persists and reloads sanitized settings", () => {
    const dir = tempDir();
    try {
        const store = createSettingsStore(dir);
        assert.equal(store.filePath, path.join(dir, "settings.json"));
        assert.deepEqual(store.get(), { ...DEFAULT_SETTINGS });

        const saved = store.set(
            {
                length: 24,
                theme: "dark",
                batchCount: 5,
                language: "en",
                windowBounds: { x: 50, y: 60, width: 900, height: 700, maximized: false }
            },
            { immediate: true }
        );
        assert.equal(saved.length, 24);
        assert.equal(saved.theme, "dark");

        const raw = JSON.parse(fs.readFileSync(store.filePath, "utf8"));
        assert.equal(raw.length, 24);
        assert.equal(raw.windowBounds.width, 900);

        const reloaded = createSettingsStore(dir).get();
        assert.equal(reloaded.length, 24);
        assert.equal(reloaded.theme, "dark");
        assert.equal(reloaded.batchCount, 5);
        assert.equal(reloaded.language, "en");
        assert.equal(reloaded.windowBounds.x, 50);

        // A partial update does not wipe the other fields
        const partial = store.set({ autoClear: false }, { immediate: true });
        assert.equal(partial.autoClear, false);
        assert.equal(partial.length, 24);

        // Reset
        const reset = store.reset();
        assert.deepEqual(reset, { ...DEFAULT_SETTINGS });
        assert.deepEqual(JSON.parse(fs.readFileSync(store.filePath, "utf8")), { ...DEFAULT_SETTINGS });

        // Deferred write followed by flush
        store.set({ history: true, wordCount: 9 });
        store.flush();
        assert.equal(createSettingsStore(dir).get().history, true);
        assert.equal(createSettingsStore(dir).get().wordCount, 9);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("settings store falls back to defaults when file is corrupted", () => {
    const dir = tempDir();
    try {
        fs.writeFileSync(path.join(dir, "settings.json"), "{ not valid json", "utf8");
        const store = createSettingsStore(dir);
        assert.deepEqual(store.get(), { ...DEFAULT_SETTINGS });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("SettingsStore is a class with a validating constructor and factory-compatible API", () => {
    const dir = tempDir();
    try {
        const store = createSettingsStore(dir);
        assert.ok(store instanceof SettingsStore);
        assert.ok(new SettingsStore(dir) instanceof SettingsStore);

        for (const invalid of [undefined, null, "", "   ", 42, {}]) {
            assert.throws(() => new SettingsStore(invalid), TypeError);
        }
        assert.equal(store.filePath, path.join(path.resolve(dir), "settings.json"));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("sanitizeSettings drops unknown keys and resists prototype pollution", () => {
    const polluted = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"length":20,"evil":"x"}');
    const clean = sanitizeSettings(polluted);

    assert.equal(clean.evil, undefined);
    assert.equal(clean.length, 20);
    assert.equal(Object.getPrototypeOf(clean), Object.prototype);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.deepEqual(Object.keys(clean).sort(), Object.keys(DEFAULT_SETTINGS).sort());

    // Arrays and non-objects are treated as invalid input.
    assert.deepEqual(sanitizeSettings([]), { ...DEFAULT_SETTINGS });
    assert.deepEqual(sanitizeSettings("string"), { ...DEFAULT_SETTINGS });
    assert.deepEqual(sanitizeSettings(123), { ...DEFAULT_SETTINGS });

    // Hostile value types cannot throw or poison defaults.
    const weird = sanitizeSettings({
        length: Symbol("length"),
        wordCount: {},
        batchCount: Symbol("batchCount"),
        windowBounds: []
    });
    assert.equal(weird.length, DEFAULT_SETTINGS.length);
    assert.equal(weird.wordCount, DEFAULT_SETTINGS.wordCount);
    assert.equal(weird.batchCount, DEFAULT_SETTINGS.batchCount);
    assert.equal(weird.windowBounds, null);
});

test("settings store isolates callers from its internal state", () => {
    const dir = tempDir();
    try {
        const store = createSettingsStore(dir);
        store.set({ windowBounds: { x: 10, y: 20, width: 800, height: 700, maximized: false }, length: 30 }, { immediate: true });

        const first = store.get();
        first.length = 1;
        first.windowBounds.x = 9999;
        const second = store.get();
        assert.equal(second.length, 30);
        assert.equal(second.windowBounds.x, 10);

        // Non-object patches are ignored and never wipe existing valid settings.
        for (const badPatch of [null, undefined, "oops", 42, ["x"]]) {
            const result = store.set(badPatch, { immediate: true });
            assert.equal(result.length, 30);
            assert.equal(result.windowBounds.width, 800);
        }

        // Explicit null clears the window bounds.
        assert.equal(store.set({ windowBounds: null }, { immediate: true }).windowBounds, null);
        assert.equal(store.set({ windowBounds: { x: 0, y: 0, width: 10, height: 10 } }, { immediate: true }).windowBounds, null);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("settings store rejects oversized or non-object files and creates missing directories", () => {
    const dir = tempDir();
    try {
        const settingsPath = path.join(dir, "settings.json");
        fs.writeFileSync(settingsPath, JSON.stringify({ length: 30, padding: "x".repeat(MAX_SETTINGS_BYTES) }), "utf8");
        assert.deepEqual(createSettingsStore(dir).get(), { ...DEFAULT_SETTINGS });

        fs.writeFileSync(settingsPath, "[1,2,3]", "utf8");
        assert.deepEqual(createSettingsStore(dir).get(), { ...DEFAULT_SETTINGS });

        const nested = path.join(dir, "missing", "profile");
        const store = createSettingsStore(nested);
        store.set({ autoClear: false }, { immediate: true });
        assert.equal(fs.existsSync(store.filePath), true);
        assert.equal(createSettingsStore(nested).get().autoClear, false);

        // Atomic writes leave no temporary files behind.
        assert.deepEqual(
            fs.readdirSync(dir).filter((name) => name.endsWith(".tmp")),
            []
        );
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("settings store refuses a symlinked settings file and never writes through it", { skip: process.platform === "win32" }, () => {
    const dir = tempDir();
    try {
        const target = path.join(dir, "outside.json");
        fs.writeFileSync(target, JSON.stringify({ length: 30, language: "en" }), "utf8");
        fs.symlinkSync(target, path.join(dir, "settings.json"));

        const store = createSettingsStore(dir);
        assert.deepEqual(store.get(), { ...DEFAULT_SETTINGS });

        store.set({ theme: "dark", length: 24 }, { immediate: true });
        assert.equal(JSON.parse(fs.readFileSync(target, "utf8")).length, 30, "write must not modify the symlink target");
        assert.equal(createSettingsStore(dir).get().theme, "dark");
        assert.equal(fs.lstatSync(store.filePath).isSymbolicLink(), false, "the settings file must be replaced by a real file");
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("settings file is written with owner-only permissions on POSIX", { skip: process.platform === "win32" }, () => {
    const dir = tempDir();
    try {
        const store = createSettingsStore(dir);
        store.set({ theme: "dark" }, { immediate: true });
        assert.equal(fs.statSync(store.filePath).mode & 0o777, 0o600);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
