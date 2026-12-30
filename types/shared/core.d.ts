/**
 * Shared core contracts for `src/core.js` (used by the renderer, PWA, Electron
 * main/tests). Type-only: no runtime code is imported from this file.
 */

export type StrengthLevelKey = "veryWeak" | "weak" | "fair" | "strong" | "veryStrong";
export type GenerationErrorCode = "NO_CHARSET" | "NO_WORDLIST";
export type CharacterGroupName = "upper" | "lower" | "numbers" | "symbols";

export interface CryptoSource {
    getRandomValues<T extends ArrayBufferView<ArrayBuffer>>(array: T): T;
}

export interface CharacterOptions {
    upper?: boolean;
    lower?: boolean;
    numbers?: boolean;
    symbols?: boolean;
    excludeSimilar?: boolean;
}

export interface PasswordGeneratorOptions extends CharacterOptions {
    length?: number;
}

export interface PassphraseGeneratorOptions extends CharacterOptions {
    wordCount?: number;
    separator?: string;
    wordlist?: readonly string[];
}

export interface GenerateOptions extends PasswordGeneratorOptions, PassphraseGeneratorOptions {
    mode?: "password" | "passphrase";
}

export interface StrengthOptions {
    bits?: number;
}

export interface EnabledCharsetGroup {
    name: CharacterGroupName;
    chars: string;
}

export interface PasswordResult {
    error?: undefined;
    password: string;
    length: number;
    poolSize: number;
    groupsUsed: number;
    entropyBits: number;
}

export interface PassphraseResult {
    error?: undefined;
    password: string;
    words: number;
    wordlistSize: number;
    entropyBits: number;
}

export interface GenerationFailure {
    error: GenerationErrorCode;
    password?: undefined;
    length?: undefined;
    poolSize?: undefined;
    groupsUsed?: undefined;
    words?: undefined;
    wordlistSize?: undefined;
    entropyBits?: undefined;
}

export type GenerationSuccess = PasswordResult | PassphraseResult;
export type GenerationResult = GenerationSuccess | GenerationFailure;

export type ClipboardClearStatus = "cleared" | "changed" | "unverified" | "unsupported" | "invalid" | "clear-failed";

export interface ClipboardClearResult {
    status: ClipboardClearStatus;
}

/**
 * Minimal clipboard surface consumed by the shared auto-clear policy.
 * Electron's clipboard and the browser Clipboard API both satisfy it;
 * handlers may be synchronous or return promises.
 */
export interface ClipboardAdapter {
    readText?: () => unknown;
    clear?: () => unknown;
    writeText?: (text: string) => unknown;
}

export interface StrengthResult {
    score: number;
    level: number;
    levelKey: StrengthLevelKey;
    bits: number;
    isCommon: boolean;
}
