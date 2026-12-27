/**
 * Public shapes of the UMD/browser-global facades (`src/core.ts`,
 * `src/i18n.ts`, `src/clipboard-policy.ts`). Type-only: no runtime code.
 */

import type {
    ClipboardClearResult,
    CryptoSource,
    GenerateOptions,
    GenerationFailure,
    GenerationResult,
    PassphraseGeneratorOptions,
    PassphraseResult,
    PasswordGeneratorOptions,
    PasswordResult,
    StrengthOptions,
    StrengthResult
} from "./core";
import type {
    CoreCharsetPolicyModule,
    CoreConstantsModule,
    CoreEntropyCalculatorModule,
    CorePassphraseGeneratorModule,
    CorePasswordGeneratorModule,
    CoreSecureRandomModule,
    CoreStrengthEstimatorModule
} from "./core-modules";
import type { LanguageCode } from "./settings";

export interface PasswordCoreFacade {
    CHARS: CoreConstantsModule["CHARS"];
    SIMILAR: string;
    LIMITS: CoreConstantsModule["LIMITS"];
    AUTO_CLEAR_SECONDS: number;
    DEFAULT_SETTINGS: CoreConstantsModule["DEFAULT_SETTINGS"];
    MAX_RANDOM: number;
    secureRandomIndex: CoreSecureRandomModule["secureRandomIndex"];
    shuffle: CoreSecureRandomModule["shuffle"];
    getEnabledGroups: CoreCharsetPolicyModule["getEnabledGroups"];
    buildPool: CoreCharsetPolicyModule["buildPool"];
    generatePassword(options?: PasswordGeneratorOptions | null, cryptoImpl?: CryptoSource | null): PasswordResult | GenerationFailure;
    generatePassphrase(options?: PassphraseGeneratorOptions | null, cryptoImpl?: CryptoSource | null): PassphraseResult | GenerationFailure;
    generate(options?: GenerateOptions | null, cryptoImpl?: CryptoSource | null): GenerationResult;
    getWordlist(options?: PassphraseGeneratorOptions | null): readonly string[] | null;
    estimatePoolSize(pwd: string): number;
    evaluateStrength(pwd: unknown, options?: StrengthOptions | null): StrengthResult | null;
    classes: {
        SecureRandom: CoreSecureRandomModule["SecureRandom"];
        CharsetPolicy: CoreCharsetPolicyModule["CharsetPolicy"];
        EntropyCalculator: CoreEntropyCalculatorModule["EntropyCalculator"];
        PasswordGenerator: CorePasswordGeneratorModule["PasswordGenerator"];
        PassphraseGenerator: CorePassphraseGeneratorModule["PassphraseGenerator"];
        StrengthEstimator: CoreStrengthEstimatorModule["StrengthEstimator"];
    };
}

export interface ClipboardPolicyModule {
    STATUS: {
        CLEARED: string;
        CHANGED: string;
        UNVERIFIED: string;
        UNSUPPORTED: string;
        INVALID: string;
        CLEAR_FAILED: string;
    };
    shouldClearClipboard(expectedText: unknown, currentText: unknown): boolean;
    clearIfUnchanged(
        clipboard: { readText?: () => unknown; clear?: () => unknown; writeText?: (text: string) => unknown } | null | undefined,
        expectedText: string
    ): Promise<ClipboardClearResult>;
}

export interface LanguageEntry {
    code: LanguageCode;
    label: string;
    flag: string;
    rtl: boolean;
}

export interface I18nElement {
    textContent: string | null;
    getAttribute(name: string): string | null;
    setAttribute(name: string, value: string): void;
}

export interface I18nDocument {
    documentElement: { lang: string; dir: string };
    querySelectorAll(selector: string): ArrayLike<I18nElement>;
}

export interface I18nModule {
    LANGUAGES: LanguageEntry[];
    STRINGS: Record<LanguageCode, Record<string, string>>;
    normalize(lang?: string): LanguageCode;
    getLanguage(lang: string): LanguageEntry;
    isRtl(lang: string): boolean;
    t(lang: string, key: string, vars?: Record<string, string | number>): string;
    apply(lang: string, doc?: I18nDocument): string;
}
