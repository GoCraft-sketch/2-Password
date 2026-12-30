"use strict";

/**
 * Application settings store (a local JSON file inside the user data directory).
 * Used only in the main process and never accesses the network.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type {
    BatchCount,
    BooleanSettingKey,
    LanguageCode,
    Separator,
    ThemeSetting,
    UserSettings,
    WindowBounds
} from "./types/shared/settings.js";

const MAX_SETTINGS_BYTES = 64 * 1024;
const WRITE_DEBOUNCE_MS = 250;

const BOOLEAN_KEYS: readonly BooleanSettingKey[] = Object.freeze([
    "upper",
    "lower",
    "numbers",
    "symbols",
    "excludeSimilar",
    "autoClear",
    "history"
]);

const LIMITS: Readonly<{
    minLength: number;
    maxLength: number;
    minWords: number;
    maxWords: number;
    batchOptions: readonly BatchCount[];
    separators: readonly Separator[];
    themes: readonly ThemeSetting[];
    languages: readonly LanguageCode[];
}> = Object.freeze({
    minLength: 1,
    maxLength: 60,
    minWords: 3,
    maxWords: 10,
    batchOptions: Object.freeze([1, 5, 10, 20]) as readonly BatchCount[],
    separators: Object.freeze(["-", " ", ".", "_"]) as readonly Separator[],
    themes: Object.freeze(["system", "light", "dark"]) as readonly ThemeSetting[],
    languages: Object.freeze(["ar", "en", "zh", "de", "tr", "fr", "ar-TN", "es", "hi", "eo"]) as readonly LanguageCode[]
});

const DEFAULT_SETTINGS: Readonly<UserSettings> = Object.freeze({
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

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasOwn(object: object, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(object, key);
}

function parseStrictInt(value: unknown): number | null {
    if (typeof value === "number") {
        return Number.isFinite(value) ? Math.trunc(value) : null;
    }
    if (typeof value === "string") {
        const trimmed = value.trim();
        if (!/^[+-]?\d+$/.test(trimmed)) return null;
        const parsed = Number(trimmed);
        return Number.isSafeInteger(parsed) ? parsed : null;
    }
    return null;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    const parsed = parseStrictInt(value);
    if (parsed === null) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function sanitizeBounds(raw: unknown): WindowBounds | null {
    if (!isRecord(raw)) return null;
    // Bounds must already be finite numbers: coercing strings/booleans/null
    // would turn garbage into plausible window rectangles.
    const { x, y, width, height } = raw;
    if (typeof x !== "number" || typeof y !== "number" || typeof width !== "number" || typeof height !== "number") {
        return null;
    }
    if (![x, y, width, height].every(Number.isFinite)) return null;
    if (width < 480 || height < 560 || width > 10000 || height > 10000) return null;
    return {
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(width),
        height: Math.round(height),
        maximized: raw.maximized === true
    };
}

/**
 * Returns a clean settings object containing only known keys with validated values.
 * Unknown keys (including prototype-pollution attempts such as "__proto__") are dropped.
 */
function sanitizeSettings(input: unknown, defaults: Readonly<UserSettings> = DEFAULT_SETTINGS): UserSettings {
    const src: Record<string, unknown> = isRecord(input) ? { ...input } : {};
    const result: UserSettings = { ...defaults };

    const language = src.language as LanguageCode;
    const theme = src.theme as ThemeSetting;
    const separator = src.separator as Separator;

    result.language = LIMITS.languages.includes(language) ? language : defaults.language;
    result.theme = LIMITS.themes.includes(theme) ? theme : defaults.theme;
    result.mode = src.mode === "password" || src.mode === "passphrase" ? src.mode : defaults.mode;
    result.length = clampInt(src.length, LIMITS.minLength, LIMITS.maxLength, defaults.length);
    result.wordCount = clampInt(src.wordCount, LIMITS.minWords, LIMITS.maxWords, defaults.wordCount);
    result.separator = LIMITS.separators.includes(separator) ? separator : defaults.separator;

    for (const key of BOOLEAN_KEYS) {
        const value = src[key];
        if (typeof value === "boolean") result[key] = value;
    }

    const batch = parseStrictInt(src.batchCount);
    const batchCount = batch as BatchCount;
    result.batchCount = batch !== null && LIMITS.batchOptions.includes(batchCount) ? batchCount : defaults.batchCount;

    result.windowBounds = hasOwn(src, "windowBounds") ? sanitizeBounds(src.windowBounds) : defaults.windowBounds;

    return result;
}

/**
 * Owns the user's settings file: validated reads, debounced atomic writes and
 * defensive copies so callers cannot mutate the in-memory state directly.
 */
export class SettingsStore {
    #directory: string;
    #filePath: string;
    #current: UserSettings;
    #writeTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(userDataDir: string) {
        if (typeof userDataDir !== "string" || userDataDir.trim().length === 0) {
            throw new TypeError("userDataDir must be a non-empty string");
        }
        this.#directory = path.resolve(userDataDir);
        this.#filePath = path.join(this.#directory, "settings.json");
        this.#current = this.#readFromDisk();
    }

    get filePath(): string {
        return this.#filePath;
    }

    #readFromDisk(): UserSettings {
        try {
            // lstatSync refuses to follow a symlink placed at the settings path,
            // so a hostile link cannot redirect reads to arbitrary files.
            const stat = fs.lstatSync(this.#filePath);
            if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_SETTINGS_BYTES) {
                return sanitizeSettings({});
            }
            return sanitizeSettings(JSON.parse(fs.readFileSync(this.#filePath, "utf8")));
        } catch (error) {
            return sanitizeSettings({});
        }
    }

    #clearWriteTimer(): void {
        if (!this.#writeTimer) return;
        clearTimeout(this.#writeTimer);
        this.#writeTimer = null;
    }

    #writeNow(): void {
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

    #copy(): UserSettings {
        return {
            ...this.#current,
            windowBounds: this.#current.windowBounds ? { ...this.#current.windowBounds } : null
        };
    }

    get(): UserSettings {
        return this.#copy();
    }

    /**
     * Merges a partial patch into the current settings, validates the result,
     * and schedules (or immediately performs) an atomic write.
     */
    set(patch?: unknown, options: { immediate?: boolean } = {}): UserSettings {
        const patchObject: Record<string, unknown> = isRecord(patch) ? { ...patch } : {};
        const merged = { ...this.#current, ...patchObject } as UserSettings;
        // Allow bounds to be cleared explicitly when resetting the window.
        if (hasOwn(patchObject, "windowBounds") && patchObject.windowBounds === null) {
            merged.windowBounds = null;
        }
        this.#current = sanitizeSettings(merged);

        if (options && options.immediate) {
            this.#writeNow();
        } else {
            this.#clearWriteTimer();
            const timer = setTimeout(() => this.#writeNow(), WRITE_DEBOUNCE_MS);
            this.#writeTimer = timer;
            if (typeof timer.unref === "function") timer.unref();
        }
        return this.#copy();
    }

    reset(): UserSettings {
        this.#current = sanitizeSettings({});
        this.#writeNow();
        return this.#copy();
    }

    flush(): void {
        this.#writeNow();
    }
}

export function createSettingsStore(userDataDir: string): SettingsStore {
    return new SettingsStore(userDataDir);
}

export { LIMITS, DEFAULT_SETTINGS, MAX_SETTINGS_BYTES, sanitizeSettings, sanitizeBounds };
