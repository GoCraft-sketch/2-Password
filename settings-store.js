"use strict";

/**
 * Application settings store (a local JSON file inside the user data directory).
 * Used only in the main process and never accesses the network.
 */

const fs = require("node:fs");
const path = require("node:path");

const LIMITS = Object.freeze({
    minLength: 1,
    maxLength: 60,
    minWords: 3,
    maxWords: 10,
    batchOptions: Object.freeze([1, 5, 10, 20]),
    separators: Object.freeze(["-", " ", ".", "_"]),
    themes: Object.freeze(["system", "light", "dark"]),
    languages: Object.freeze(["ar", "en", "zh", "de", "tr", "fr", "ar-TN", "es", "hi", "eo"])
});

const DEFAULT_SETTINGS = Object.freeze({
    language: "ar",
    theme: "system",
    mode: "password",
    length: 16,
    wordCount: 6,
    separator: "-",
    upper: true,
    lower: true,
    numbers: true,
    symbols: true,
    excludeSimilar: false,
    batchCount: 1,
    autoClear: true,
    history: false,
    windowBounds: null
});

function clampInt(value, min, max, fallback) {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function sanitizeBounds(raw) {
    if (!raw || typeof raw !== "object") return null;
    const x = Number(raw.x);
    const y = Number(raw.y);
    const width = Number(raw.width);
    const height = Number(raw.height);
    if (![x, y, width, height].every(Number.isFinite)) return null;
    if (width < 480 || height < 560 || width > 10000 || height > 10000) return null;
    return {
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(width),
        height: Math.round(height),
        maximized: Boolean(raw.maximized)
    };
}

function sanitizeSettings(input, defaults = DEFAULT_SETTINGS) {
    const src = input && typeof input === "object" ? input : {};
    const result = { ...defaults };

    result.language = LIMITS.languages.includes(src.language) ? src.language : defaults.language;
    result.theme = LIMITS.themes.includes(src.theme) ? src.theme : defaults.theme;
    result.mode = src.mode === "passphrase" ? "passphrase" : "password";
    result.length = clampInt(src.length, LIMITS.minLength, LIMITS.maxLength, defaults.length);
    result.wordCount = clampInt(src.wordCount, LIMITS.minWords, LIMITS.maxWords, defaults.wordCount);
    result.separator = LIMITS.separators.includes(src.separator) ? src.separator : defaults.separator;

    for (const key of ["upper", "lower", "numbers", "symbols", "excludeSimilar", "autoClear", "history"]) {
        if (typeof src[key] === "boolean") result[key] = src[key];
    }

    const batch = Number.parseInt(src.batchCount, 10);
    result.batchCount = LIMITS.batchOptions.includes(batch) ? batch : defaults.batchCount;

    if (src.windowBounds !== undefined) {
        result.windowBounds = sanitizeBounds(src.windowBounds);
    } else {
        result.windowBounds = defaults.windowBounds;
    }

    return result;
}

function createSettingsStore(userDataDir) {
    const filePath = path.join(userDataDir, "settings.json");
    let current = load();
    let writeTimer = null;

    function load() {
        try {
            const raw = fs.readFileSync(filePath, "utf8");
            const parsed = JSON.parse(raw);
            return sanitizeSettings(parsed);
        } catch (error) {
            return sanitizeSettings({});
        }
    }

    function writeNow() {
        if (writeTimer) {
            clearTimeout(writeTimer);
            writeTimer = null;
        }
        try {
            fs.mkdirSync(userDataDir, { recursive: true });
            const tempPath = filePath + ".tmp";
            fs.writeFileSync(tempPath, JSON.stringify(current, null, 2) + "\n", "utf8");
            fs.renameSync(tempPath, filePath);
        } catch (error) {
            // Do not crash the app if settings cannot be saved (full disk or permissions).
            console.error("Failed to save settings:", error.message);
        }
    }

    function get() {
        return { ...current, windowBounds: current.windowBounds ? { ...current.windowBounds } : null };
    }

    /**
     * @param {object} patch
     * @param {{immediate?: boolean}} [options]
     */
    function set(patch, options = {}) {
        const merged = { ...current, ...(patch && typeof patch === "object" ? patch : {}) };
        // Allow bounds to be cleared explicitly when resetting the window.
        if (patch && patch.windowBounds === null) merged.windowBounds = null;
        current = sanitizeSettings(merged);
        if (options.immediate) {
            writeNow();
        } else {
            if (writeTimer) clearTimeout(writeTimer);
            writeTimer = setTimeout(writeNow, 250);
            if (typeof writeTimer.unref === "function") writeTimer.unref();
        }
        return get();
    }

    function reset() {
        current = sanitizeSettings({});
        writeNow();
        return get();
    }

    return {
        filePath,
        get,
        set,
        reset,
        flush: writeNow
    };
}

module.exports = {
    LIMITS,
    DEFAULT_SETTINGS,
    sanitizeSettings,
    sanitizeBounds,
    createSettingsStore
};
