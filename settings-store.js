"use strict";

/**
 * Application settings store (a local JSON file inside the user data directory).
 * Used only in the main process and never accesses the network.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const MAX_SETTINGS_BYTES = 64 * 1024;
const WRITE_DEBOUNCE_MS = 250;
const BOOLEAN_KEYS = Object.freeze([
    "upper",
    "lower",
    "numbers",
    "symbols",
    "excludeSimilar",
    "autoClear",
    "history"
]);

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

function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
}

function clampInt(value, min, max, fallback) {
    if (typeof value !== "number" && typeof value !== "string") return fallback;
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function sanitizeBounds(raw) {
    if (!isRecord(raw)) return null;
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

/**
 * Returns a clean settings object containing only known keys with validated values.
 * Unknown keys (including prototype-pollution attempts such as "__proto__") are dropped.
 */
function sanitizeSettings(input, defaults = DEFAULT_SETTINGS) {
    const src = isRecord(input) ? { ...input } : {};
    const result = { ...defaults };

    result.language = LIMITS.languages.includes(src.language) ? src.language : defaults.language;
    result.theme = LIMITS.themes.includes(src.theme) ? src.theme : defaults.theme;
    result.mode = src.mode === "passphrase" ? "passphrase" : "password";
    result.length = clampInt(src.length, LIMITS.minLength, LIMITS.maxLength, defaults.length);
    result.wordCount = clampInt(src.wordCount, LIMITS.minWords, LIMITS.maxWords, defaults.wordCount);
    result.separator = LIMITS.separators.includes(src.separator) ? src.separator : defaults.separator;

    for (const key of BOOLEAN_KEYS) {
        if (typeof src[key] === "boolean") result[key] = src[key];
    }

    const batch = typeof src.batchCount === "number" || typeof src.batchCount === "string"
        ? Number.parseInt(src.batchCount, 10)
        : Number.NaN;
    result.batchCount = LIMITS.batchOptions.includes(batch) ? batch : defaults.batchCount;

    result.windowBounds = hasOwn(src, "windowBounds")
        ? sanitizeBounds(src.windowBounds)
        : defaults.windowBounds;

    return result;
}

/**
 * Owns the user's settings file: validated reads, debounced atomic writes and
 * defensive copies so callers cannot mutate the in-memory state directly.
 */
class SettingsStore {
    #directory;
    #filePath;
    #current;
    #writeTimer = null;

    constructor(userDataDir) {
        if (typeof userDataDir !== "string" || userDataDir.trim().length === 0) {
            throw new TypeError("userDataDir must be a non-empty string");
        }
        this.#directory = path.resolve(userDataDir);
        this.#filePath = path.join(this.#directory, "settings.json");
        this.#current = this.#readFromDisk();
    }

    get filePath() {
        return this.#filePath;
    }

    #readFromDisk() {
        try {
            const stat = fs.statSync(this.#filePath);
            if (!stat.isFile() || stat.size > MAX_SETTINGS_BYTES) {
                return sanitizeSettings({});
            }
            return sanitizeSettings(JSON.parse(fs.readFileSync(this.#filePath, "utf8")));
        } catch (error) {
            return sanitizeSettings({});
        }
    }

    #clearWriteTimer() {
        if (!this.#writeTimer) return;
        clearTimeout(this.#writeTimer);
        this.#writeTimer = null;
    }

    #writeNow() {
        this.#clearWriteTimer();
        // A random suffix and exclusive create prevent collisions and symlink tricks in shared directories.
        const tempPath = `${this.#filePath}.${process.pid}.${crypto.randomBytes(8).toString("hex")}.tmp`;
        try {
            fs.mkdirSync(this.#directory, { recursive: true, mode: 0o700 });
            const payload = JSON.stringify(this.#current, null, 2) + "\n";
            const fd = fs.openSync(tempPath, "wx", 0o600);
            try {
                fs.writeFileSync(fd, payload, "utf8");
                fs.fsyncSync(fd);
            } finally {
                fs.closeSync(fd);
            }
            fs.renameSync(tempPath, this.#filePath);
        } catch (error) {
            try {
                fs.rmSync(tempPath, { force: true });
            } catch (cleanupError) {
                // Ignore cleanup errors; the original error is reported below.
            }
            // Do not crash the app if settings cannot be saved (full disk or permissions).
            console.error("Failed to save settings:", error.message);
        }
    }

    #copy() {
        return {
            ...this.#current,
            windowBounds: this.#current.windowBounds ? { ...this.#current.windowBounds } : null
        };
    }

    get() {
        return this.#copy();
    }

    /**
     * Merges a partial patch into the current settings, validates the result,
     * and schedules (or immediately performs) an atomic write.
     *
     * @param {object} patch
     * @param {{immediate?: boolean}} [options]
     */
    set(patch, options = {}) {
        const patchObject = isRecord(patch) ? { ...patch } : {};
        const merged = { ...this.#current, ...patchObject };
        // Allow bounds to be cleared explicitly when resetting the window.
        if (hasOwn(patchObject, "windowBounds") && patchObject.windowBounds === null) {
            merged.windowBounds = null;
        }
        this.#current = sanitizeSettings(merged);

        if (options && options.immediate) {
            this.#writeNow();
        } else {
            this.#clearWriteTimer();
            this.#writeTimer = setTimeout(() => this.#writeNow(), WRITE_DEBOUNCE_MS);
            if (typeof this.#writeTimer.unref === "function") this.#writeTimer.unref();
        }
        return this.#copy();
    }

    reset() {
        this.#current = sanitizeSettings({});
        this.#writeNow();
        return this.#copy();
    }

    flush() {
        this.#writeNow();
    }
}

function createSettingsStore(userDataDir) {
    return new SettingsStore(userDataDir);
}

module.exports = {
    LIMITS,
    DEFAULT_SETTINGS,
    MAX_SETTINGS_BYTES,
    sanitizeSettings,
    sanitizeBounds,
    SettingsStore,
    createSettingsStore
};
