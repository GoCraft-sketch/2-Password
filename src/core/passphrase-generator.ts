/* ============================================================
   2 Password - Passphrase generator (Diceware)
   Shared by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
import type { CryptoSource, GenerationFailure, PassphraseGeneratorOptions, PassphraseResult } from "../../types/shared/core";
import type {
    CoreConstantsModule,
    CoreEntropyCalculatorModule,
    CorePassphraseGeneratorModule,
    CoreSecureRandomModule
} from "../../types/shared/core-modules";

declare const module: { exports: unknown } | undefined;
declare function require(id: string): unknown;

(function (
    root: typeof globalThis,
    factory: (
        constants: CoreConstantsModule,
        secureRandom: CoreSecureRandomModule,
        entropyCalculator: CoreEntropyCalculatorModule
    ) => CorePassphraseGeneratorModule
) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(
            require("./constants.js") as CoreConstantsModule,
            require("./secure-random.js") as CoreSecureRandomModule,
            require("./entropy-calculator.js") as CoreEntropyCalculatorModule
        );
    } else {
        root.PasswordCorePassphraseGenerator = factory(
            root.PasswordCoreConstants,
            root.PasswordCoreSecureRandom,
            root.PasswordCoreEntropyCalculator
        );
    }
})(
    typeof globalThis !== "undefined" ? globalThis : (this as unknown as typeof globalThis),
    function (
        constants: CoreConstantsModule,
        secureRandom: CoreSecureRandomModule,
        entropyCalculator: CoreEntropyCalculatorModule
    ): CorePassphraseGeneratorModule {
        "use strict";

        const LIMITS = constants.LIMITS;
        const MIN_WORDLIST_SIZE = constants.MIN_WORDLIST_SIZE;
        const clampInt = constants.clampInt;
        const SecureRandom = secureRandom.SecureRandom;
        const EntropyCalculator = entropyCalculator.EntropyCalculator;

        /* ---------- Passphrase generation (Diceware) ---------- */
        class PassphraseGenerator {
            random: InstanceType<CoreSecureRandomModule["SecureRandom"]>;

            constructor(cryptoImpl?: CryptoSource | null) {
                this.random = new SecureRandom(cryptoImpl);
            }

            /** Rejects wordlists containing non-string or empty entries. */
            static isValidWordlist(list: readonly unknown[]): boolean {
                for (let i = 0; i < list.length; i++) {
                    const word = list[i];
                    if (typeof word !== "string" || word.length === 0) return false;
                }
                return true;
            }

            static resolveWordlist(options?: PassphraseGeneratorOptions | null): readonly string[] | null {
                if (options && Array.isArray(options.wordlist) && options.wordlist.length > 0) {
                    return options.wordlist;
                }
                const globalWords = globalThis.TWO_PASSWORD_WORDS;
                if (Array.isArray(globalWords)) {
                    return globalWords;
                }
                return null;
            }

            generate(options?: PassphraseGeneratorOptions | null): PassphraseResult | GenerationFailure {
                const opts = options || {};
                const wordCount = clampInt(opts.wordCount, LIMITS.minWords, LIMITS.maxWords, LIMITS.defaultWords);
                const list = PassphraseGenerator.resolveWordlist(opts);

                if (!list || list.length < MIN_WORDLIST_SIZE || !PassphraseGenerator.isValidWordlist(list)) {
                    return { error: "NO_WORDLIST" };
                }

                const separator = typeof opts.separator === "string" && opts.separator.length > 0 ? opts.separator : "-";
                const words: string[] = [];
                for (let i = 0; i < wordCount; i++) {
                    words.push(list[this.random.nextIndex(list.length)]);
                }

                return {
                    password: words.join(separator),
                    words: wordCount,
                    wordlistSize: list.length,
                    entropyBits: EntropyCalculator.forPassphrase(wordCount, list.length)
                };
            }
        }

        return {
            PassphraseGenerator: PassphraseGenerator
        };
    }
);
