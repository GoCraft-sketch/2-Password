/**
 * Shared settings model used by the Electron main process (`settings-store.js`),
 * the preload bridge, and the renderer/PWA (`src/renderer.js`).
 */

export type LanguageCode = "ar" | "en" | "zh" | "de" | "tr" | "fr" | "ar-TN" | "es" | "hi" | "eo";
export type ThemeSetting = "system" | "light" | "dark";
export type GenerationMode = "password" | "passphrase";
export type Separator = "-" | " " | "." | "_";
export type BatchCount = 1 | 5 | 10 | 20;

export type BooleanSettingKey = "upper" | "lower" | "numbers" | "symbols" | "excludeSimilar" | "autoClear" | "history";

export interface WindowBounds {
    x: number;
    y: number;
    width: number;
    height: number;
    maximized: boolean;
}

/** Fully validated settings persisted by the desktop app. */
export interface UserSettings {
    language: LanguageCode;
    theme: ThemeSetting;
    mode: GenerationMode;
    length: number;
    wordCount: number;
    separator: Separator;
    upper: boolean;
    lower: boolean;
    numbers: boolean;
    symbols: boolean;
    excludeSimilar: boolean;
    batchCount: BatchCount;
    autoClear: boolean;
    history: boolean;
    windowBounds: WindowBounds | null;
}

/** Settings handled by the renderer/PWA: the same shape without desktop window bounds. */
export type RendererSettings = Omit<UserSettings, "windowBounds"> & { windowBounds?: WindowBounds | null };

/** Partial update accepted by `settings:save` / `SettingsStore.set`. */
export type SettingsPatch = Partial<Omit<UserSettings, "windowBounds">> & { windowBounds?: WindowBounds | null };
