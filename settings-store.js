"use strict";

/**
 * Application settings store (a local JSON file inside the user data directory).
 * Used only in the main process and never accesses the network.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

/**
 * @typedef {import("./types/shared/settings").UserSettings} UserSettings
 * @typedef {import("./types/shared/settings").WindowBounds} WindowBounds
 * @typedef {import("./types/shared/settings").BooleanSettingKey} BooleanSettingKey
 * @typedef {import("./types/shared/settings").LanguageCode} LanguageCode
 * @typedef {import("./types/shared/settings").ThemeSetting} ThemeSetting
 * @typedef {import("./types/shared/settings").Separator} Separator
 * @typedef {import("./types/shared/settings").BatchCount} BatchCount
 */

const MAX_SETTINGS_BYTES = 64 * 1024;
const WRITE_DEBOUNCE_MS = 250;

/** @type {ReadonlyArray<BooleanSettingKey>} */
const BOOLEAN_KEYS = Object.freeze(["upper", "lower", "numbers", "symbols", "excludeSimilar", "autoClear", "history"]);

/**
 * @type {Readonly<{
 *     minLength: number,
 *     maxLength: number,
 *     minWords: number,
 *     maxWords: number,
 *     batchOptions: readonly BatchCount[],
 *     separators: readonly Separator[],
 *     themes: readonly ThemeSetting[],
 *     languages: readonly LanguageCode[]
 * }>}
 */
const LIMITS = Object.freeze({
    minLength: 1,
    maxLength: 60,
    minWords: 3,
    maxWords: 10,
    batchOptions: /** @type {readonly BatchCount[]} */ (Object.freeze([1, 5, 10, 20])),
    separators: /** @type {readonly Separator[]} */ (Object.freeze(["-", " ", ".", "_"])),
    themes: /** @type {readonly ThemeSetting[]} */ (Object.freeze(["system", "light", "dark"])),
    languages: /** @type {readonly LanguageCode[]} */ (Object.freeze(["ar", "en", "zh", "de", "tr", "fr", "ar-TN", "es", "hi", "eo"]))
});

/** @type {Readonly<UserSettings>} */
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

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * @param {object} object
 * @param {string} key
 * @returns {boolean}
 */
function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
}

/**
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
function clampInt(value, min, max, fallback) {
    if (typeof value !== "number" && typeof value !== "string") return fallback;
    const parsed = Number.parseInt(/** @type {string} */ (value), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

/**
 * @param {unknown} raw
 * @returns {WindowBounds | null}
 */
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
 *
 * @param {unknown} input
 * @param {Readonly<UserSettings>} [defaults]
 * @returns {UserSettings}
 */
function sanitizeSettings(input, defaults = DEFAULT_SETTINGS) {
    const src = isRecord(input) ? { ...input } : {};
    /** @type {UserSettings} */
    const result = { ...defaults };

    const language = /** @type {LanguageCode} */ (src.language);
    const theme = /** @type {ThemeSetting} */ (src.theme);
    const separator = /** @type {Separator} */ (src.separator);

    result.language = LIMITS.languages.includes(language) ? language : defaults.language;
    result.theme = LIMITS.themes.includes(theme) ? theme : defaults.theme;
    result.mode = src.mode === "passphrase" ? "passphrase" : "password";
    result.length = clampInt(src.length, LIMITS.minLength, LIMITS.maxLength, defaults.length);
    result.wordCount = clampInt(src.wordCount, LIMITS.minWords, LIMITS.maxWords, defaults.wordCount);
    result.separator = LIMITS.separators.includes(separator) ? separator : defaults.separator;

    for (const key of BOOLEAN_KEYS) {
        const value = src[key];
        if (typeof value === "boolean") result[key] = value;
    }

    const batch =
        typeof src.batchCount === "number" || typeof src.batchCount === "string"
            ? Number.parseInt(/** @type {string} */ (src.batchCount), 10)
            : Number.NaN;
    const batchCount = /** @type {BatchCount} */ (batch);
    result.batchCount = LIMITS.batchOptions.includes(batchCount) ? batchCount : defaults.batchCount;

    result.windowBounds = hasOwn(src, "windowBounds") ? sanitizeBounds(src.windowBounds) : defaults.windowBounds;

    return result;
}

/**
 * Owns the user's settings file: validated reads, debounced atomic writes and
 * defensive copies so callers cannot mutate the in-memory state directly.
 */
class SettingsStore {
    /** @type {string} */
    #directory;
    /** @type {string} */
    #filePath;
    /** @type {UserSettings} */
    #current;
    /** @type {ReturnType<typeof setTimeout> | null} */
    #writeTimer = null;

    /** @param {string} userDataDir */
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

    /** @returns {UserSettings} */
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
            console.error("Failed to save settings:", error instanceof Error ? error.message : String(error));
        }
    }

    /** @returns {UserSettings} */
    #copy() {
        return {
            ...this.#current,
            windowBounds: this.#current.windowBounds ? { ...this.#current.windowBounds } : null
        };
    }

    /** @returns {UserSettings} */
    get() {
        return this.#copy();
    }

    /**
     * Merges a partial patch into the current settings, validates the result,
     * and schedules (or immediately performs) an atomic write.
     *
     * @param {unknown} [patch]
     * @param {{immediate?: boolean}} [options]
     * @returns {UserSettings}
     */
    set(patch, options = {}) {
        /** @type {Record<string, unknown>} */
        const patchObject = isRecord(patch) ? { ...patch } : {};
        const merged = /** @type {UserSettings} */ ({ ...this.#current, ...patchObject });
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

/**
 * @param {string} userDataDir
 * @returns {SettingsStore}
 */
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
