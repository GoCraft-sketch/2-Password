import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { LIMITS, DEFAULT_SETTINGS, sanitizeSettings, sanitizeBounds, createSettingsStore } = require("../settings-store.js");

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
        x: 10, y: 21, width: 800, height: 700, maximized: false
    });
});

test("settings store persists and reloads sanitized settings", () => {
    const dir = tempDir();
    try {
        const store = createSettingsStore(dir);
        assert.equal(store.filePath, path.join(dir, "settings.json"));
        assert.deepEqual(store.get(), { ...DEFAULT_SETTINGS });

        const saved = store.set({ length: 24, theme: "dark", batchCount: 5, language: "en", windowBounds: { x: 50, y: 60, width: 900, height: 700, maximized: false } }, { immediate: true });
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
