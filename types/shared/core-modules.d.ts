/**
 * Internal type contracts for the focused modules under `src/core/`.
 * `src/core.js` composes these parts into the public `PasswordCore` facade.
 * Type-only: no runtime code is imported from this file.
 */

import type {
    CharacterOptions,
    CryptoSource,
    EnabledCharsetGroup,
    GenerationFailure,
    PassphraseGeneratorOptions,
    PassphraseResult,
    PasswordGeneratorOptions,
    PasswordResult,
    StrengthOptions,
    StrengthResult
} from "./core";

export interface CoreConstantsModule {
    CHARS: Readonly<{ upper: string; lower: string; numbers: string; symbols: string }>;
    SIMILAR: string;
    LIMITS: Readonly<{
        minLength: number;
        maxLength: number;
        defaultLength: number;
        minWords: number;
        maxWords: number;
        defaultWords: number;
    }>;
    MAX_RANDOM: number;
    AUTO_CLEAR_SECONDS: number;
    MIN_WORDLIST_SIZE: number;
    DEFAULT_SETTINGS: Readonly<Record<string, boolean | number | string>>;
    clampInt(value: unknown, min: number, max: number, fallback: number): number;
}

export interface CoreSecureRandomModule {
    MAX_RANDOM: number;
    SecureRandom: new (cryptoImpl?: CryptoSource | null) => {
        cryptoImpl: CryptoSource | null;
        nextIndex(max: number): number;
        shuffle<T>(list: T[]): T[];
    };
    secureRandomIndex(max: number, cryptoImpl?: CryptoSource | null): number;
    shuffle<T>(list: T[], cryptoImpl?: CryptoSource | null): T[];
}

export interface CoreCharsetPolicyModule {
    CHARS: CoreConstantsModule["CHARS"];
    SIMILAR: string;
    CharsetPolicy: {
        filterSimilar(chars: string): string;
        enabledGroups(options?: CharacterOptions | null): EnabledCharsetGroup[];
        buildPool(options?: CharacterOptions | null): string;
    };
    getEnabledGroups(options?: CharacterOptions | null): EnabledCharsetGroup[];
    buildPool(options?: CharacterOptions | null): string;
}

export interface CoreEntropyCalculatorModule {
    EntropyCalculator: {
        forPassword(length: number, poolSize: number): number;
        forPassphrase(wordCount: number, wordlistSize: number): number;
        estimatePoolSize(pwd: string): number;
    };
}

export interface CorePasswordGeneratorModule {
    PasswordGenerator: new (cryptoImpl?: CryptoSource | null) => {
        random: unknown;
        generate(options?: PasswordGeneratorOptions | null): PasswordResult | GenerationFailure;
    };
}

export interface CorePassphraseGeneratorModule {
    PassphraseGenerator: {
        new (cryptoImpl?: CryptoSource | null): {
            random: unknown;
            generate(options?: PassphraseGeneratorOptions | null): PassphraseResult | GenerationFailure;
        };
        isValidWordlist(list: readonly unknown[]): boolean;
        resolveWordlist(options?: PassphraseGeneratorOptions | null): readonly string[] | null;
    };
}

export interface CoreStrengthEstimatorModule {
    StrengthEstimator: {
        new (): {
            evaluate(pwd: unknown, options?: StrengthOptions | null): StrengthResult | null;
        };
        hasSequenceRun(pwd: string): boolean;
    };
}

export interface CoreModules {
    constants: CoreConstantsModule;
    secureRandom: CoreSecureRandomModule;
    charsetPolicy: CoreCharsetPolicyModule;
    entropyCalculator: CoreEntropyCalculatorModule;
    passwordGenerator: CorePasswordGeneratorModule;
    passphraseGenerator: CorePassphraseGeneratorModule;
    strengthEstimator: CoreStrengthEstimatorModule;
}
