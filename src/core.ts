/* ============================================================
   2 Password — Shared core logic (Strangler facade)
   Used by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.

   The implementation lives in focused modules under src/core/. This file
   keeps the public PasswordCore functional API and `classes` exports intact
   while composing those modules for both Node.js and the browser.
   ============================================================ */
import type {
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
} from "../types/shared/core.js";
import type { CoreModules } from "../types/shared/core-modules.js";
import type { PasswordCoreFacade } from "../types/shared/facades.js";

declare const module: { exports: unknown } | undefined;
declare function require(id: string): unknown;

(function (root: typeof globalThis, factory: (parts: CoreModules) => PasswordCoreFacade) {
    if (typeof module === "object" && module && module.exports) {
        module.exports = factory({
            constants: require("./core/constants.js") as CoreModules["constants"],
            secureRandom: require("./core/secure-random.js") as CoreModules["secureRandom"],
            charsetPolicy: require("./core/charset-policy.js") as CoreModules["charsetPolicy"],
            entropyCalculator: require("./core/entropy-calculator.js") as CoreModules["entropyCalculator"],
            passwordGenerator: require("./core/password-generator.js") as CoreModules["passwordGenerator"],
            passphraseGenerator: require("./core/passphrase-generator.js") as CoreModules["passphraseGenerator"],
            strengthEstimator: require("./core/strength-estimator.js") as CoreModules["strengthEstimator"]
        });
    } else {
        root.PasswordCore = factory({
            constants: root.PasswordCoreConstants,
            secureRandom: root.PasswordCoreSecureRandom,
            charsetPolicy: root.PasswordCoreCharsetPolicy,
            entropyCalculator: root.PasswordCoreEntropyCalculator,
            passwordGenerator: root.PasswordCorePasswordGenerator,
            passphraseGenerator: root.PasswordCorePassphraseGenerator,
            strengthEstimator: root.PasswordCoreStrengthEstimator
        });
    }
})(
    typeof globalThis !== "undefined" ? globalThis : (this as unknown as typeof globalThis),
    function (parts: CoreModules): PasswordCoreFacade {
        "use strict";

        const constants = parts.constants;
        const secureRandom = parts.secureRandom;
        const charsetPolicy = parts.charsetPolicy;
        const entropyCalculator = parts.entropyCalculator;
        const passwordGenerator = parts.passwordGenerator;
        const passphraseGenerator = parts.passphraseGenerator;
        const strengthEstimator = parts.strengthEstimator;

        const SecureRandom = secureRandom.SecureRandom;
        const CharsetPolicy = charsetPolicy.CharsetPolicy;
        const EntropyCalculator = entropyCalculator.EntropyCalculator;
        const PasswordGenerator = passwordGenerator.PasswordGenerator;
        const PassphraseGenerator = passphraseGenerator.PassphraseGenerator;
        const StrengthEstimator = strengthEstimator.StrengthEstimator;

        function generatePassword(
            options?: PasswordGeneratorOptions | null,
            cryptoImpl?: CryptoSource | null
        ): PasswordResult | GenerationFailure {
            return new PasswordGenerator(cryptoImpl).generate(options);
        }

        function getWordlist(options?: PassphraseGeneratorOptions | null): readonly string[] | null {
            return PassphraseGenerator.resolveWordlist(options);
        }

        function generatePassphrase(
            options?: PassphraseGeneratorOptions | null,
            cryptoImpl?: CryptoSource | null
        ): PassphraseResult | GenerationFailure {
            return new PassphraseGenerator(cryptoImpl).generate(options);
        }

        function generate(options?: GenerateOptions | null, cryptoImpl?: CryptoSource | null): GenerationResult {
            const opts = options || {};
            return opts.mode === "passphrase" ? generatePassphrase(opts, cryptoImpl) : generatePassword(opts, cryptoImpl);
        }

        function estimatePoolSize(pwd: string): number {
            return EntropyCalculator.estimatePoolSize(pwd);
        }

        function evaluateStrength(pwd: unknown, options?: StrengthOptions | null): StrengthResult | null {
            return new StrengthEstimator().evaluate(pwd, options);
        }

        return {
            CHARS: constants.CHARS,
            SIMILAR: constants.SIMILAR,
            LIMITS: constants.LIMITS,
            AUTO_CLEAR_SECONDS: constants.AUTO_CLEAR_SECONDS,
            DEFAULT_SETTINGS: constants.DEFAULT_SETTINGS,
            MAX_RANDOM: constants.MAX_RANDOM,
            secureRandomIndex: secureRandom.secureRandomIndex,
            shuffle: secureRandom.shuffle,
            getEnabledGroups: charsetPolicy.getEnabledGroups,
            buildPool: charsetPolicy.buildPool,
            generatePassword: generatePassword,
            generatePassphrase: generatePassphrase,
            generate: generate,
            getWordlist: getWordlist,
            estimatePoolSize: estimatePoolSize,
            evaluateStrength: evaluateStrength,
            classes: Object.freeze({
                SecureRandom: SecureRandom,
                CharsetPolicy: CharsetPolicy,
                EntropyCalculator: EntropyCalculator,
                PasswordGenerator: PasswordGenerator,
                PassphraseGenerator: PassphraseGenerator,
                StrengthEstimator: StrengthEstimator
            })
        };
    }
);
