/* ============================================================
   2 Password — Shared core logic (Strangler facade)
   Used by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.

   The implementation lives in focused modules under src/core/. This file
   keeps the public PasswordCore functional API and `classes` exports intact
   while composing those modules for both Node.js and the browser.
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory({
            constants: require("./core/constants.js"),
            secureRandom: require("./core/secure-random.js"),
            charsetPolicy: require("./core/charset-policy.js"),
            entropyCalculator: require("./core/entropy-calculator.js"),
            passwordGenerator: require("./core/password-generator.js"),
            passphraseGenerator: require("./core/passphrase-generator.js"),
            strengthEstimator: require("./core/strength-estimator.js")
        });
    } else {
        var globalScope = /** @type {any} */ (root);
        globalScope.PasswordCore = factory({
            constants: globalScope.PasswordCoreConstants,
            secureRandom: globalScope.PasswordCoreSecureRandom,
            charsetPolicy: globalScope.PasswordCoreCharsetPolicy,
            entropyCalculator: globalScope.PasswordCoreEntropyCalculator,
            passwordGenerator: globalScope.PasswordCorePasswordGenerator,
            passphraseGenerator: globalScope.PasswordCorePassphraseGenerator,
            strengthEstimator: globalScope.PasswordCoreStrengthEstimator
        });
    }
})(
    typeof globalThis !== "undefined" ? globalThis : this,
    /** @param {import("../types/shared/core-modules").CoreModules} parts */
    function (parts) {
        "use strict";

        /**
         * @typedef {import("../types/shared/core").CryptoSource} CryptoSource
         * @typedef {import("../types/shared/core").CharacterOptions} CharacterOptions
         * @typedef {import("../types/shared/core").PasswordGeneratorOptions} PasswordGeneratorOptions
         * @typedef {import("../types/shared/core").PassphraseGeneratorOptions} PassphraseGeneratorOptions
         * @typedef {import("../types/shared/core").GenerateOptions} GenerateOptions
         * @typedef {import("../types/shared/core").StrengthOptions} StrengthOptions
         * @typedef {import("../types/shared/core").StrengthResult} StrengthResult
         * @typedef {import("../types/shared/core").EnabledCharsetGroup} EnabledCharsetGroup
         * @typedef {import("../types/shared/core").PasswordResult} PasswordResult
         * @typedef {import("../types/shared/core").PassphraseResult} PassphraseResult
         * @typedef {import("../types/shared/core").GenerationFailure} GenerationFailure
         * @typedef {import("../types/shared/core").GenerationResult} GenerationResult
         */

        /**
         * @typedef {{
         *     CHARS: Readonly<{ upper: string, lower: string, numbers: string, symbols: string }>,
         *     SIMILAR: string,
         *     LIMITS: Readonly<{
         *         minLength: number, maxLength: number, defaultLength: number,
         *         minWords: number, maxWords: number, defaultWords: number
         *     }>,
         *     AUTO_CLEAR_SECONDS: number,
         *     MAX_RANDOM: number,
         *     DEFAULT_SETTINGS: Readonly<Record<string, unknown>>,
         *     clampInt: (value: unknown, min: number, max: number, fallback: number) => number
         * }} CoreConstants
         */

        /**
         * @typedef {{
         *     constants: CoreConstants,
         *     secureRandom: {
         *         SecureRandom: new (cryptoImpl?: CryptoSource | null) => {
         *             nextIndex(max: number): number,
         *             shuffle<T>(list: T[]): T[]
         *         },
         *         secureRandomIndex: (max: number, cryptoImpl?: CryptoSource | null) => number,
         *         shuffle: <T>(list: T[], cryptoImpl?: CryptoSource | null) => T[]
         *     },
         *     charsetPolicy: {
         *         CharsetPolicy: {
         *             filterSimilar(chars: string): string,
         *             enabledGroups(options?: CharacterOptions | null): EnabledCharsetGroup[],
         *             buildPool(options?: CharacterOptions | null): string
         *         },
         *         getEnabledGroups: (options?: CharacterOptions | null) => EnabledCharsetGroup[],
         *         buildPool: (options?: CharacterOptions | null) => string
         *     },
         *     entropyCalculator: {
         *         EntropyCalculator: {
         *             forPassword(length: number, poolSize: number): number,
         *             forPassphrase(wordCount: number, wordlistSize: number): number,
         *             estimatePoolSize(pwd: string): number
         *         }
         *     },
         *     passwordGenerator: {
         *         PasswordGenerator: new (cryptoImpl?: CryptoSource | null) => {
         *             generate(options?: PasswordGeneratorOptions | null): PasswordResult | GenerationFailure
         *         }
         *     },
         *     passphraseGenerator: {
         *         PassphraseGenerator: {
         *             new (cryptoImpl?: CryptoSource | null): {
         *                 generate(options?: PassphraseGeneratorOptions | null): PassphraseResult | GenerationFailure
         *             },
         *             resolveWordlist(options?: PassphraseGeneratorOptions | null): readonly string[] | null
         *         }
         *     },
         *     strengthEstimator: {
         *         StrengthEstimator: {
         *             new (): {
         *                 evaluate(pwd: unknown, options?: StrengthOptions | null): StrengthResult | null
         *             },
         *             hasSequenceRun(pwd: string): boolean
         *         }
         *     }
         * }} CoreParts
         */

        /** @type {CoreParts} */
        var coreParts = parts;
        var constants = coreParts.constants;
        var secureRandom = coreParts.secureRandom;
        var charsetPolicy = coreParts.charsetPolicy;
        var entropyCalculator = coreParts.entropyCalculator;
        var passwordGenerator = coreParts.passwordGenerator;
        var passphraseGenerator = coreParts.passphraseGenerator;
        var strengthEstimator = coreParts.strengthEstimator;

        var SecureRandom = secureRandom.SecureRandom;
        var CharsetPolicy = charsetPolicy.CharsetPolicy;
        var EntropyCalculator = entropyCalculator.EntropyCalculator;
        var PasswordGenerator = passwordGenerator.PasswordGenerator;
        var PassphraseGenerator = passphraseGenerator.PassphraseGenerator;
        var StrengthEstimator = strengthEstimator.StrengthEstimator;

        /**
         * @param {PasswordGeneratorOptions | null | undefined} [options]
         * @param {CryptoSource | null} [cryptoImpl]
         * @returns {PasswordResult | GenerationFailure}
         */
        function generatePassword(options, cryptoImpl) {
            return new PasswordGenerator(cryptoImpl).generate(options);
        }

        /**
         * @param {PassphraseGeneratorOptions | null | undefined} [options]
         * @returns {readonly string[] | null}
         */
        function getWordlist(options) {
            return PassphraseGenerator.resolveWordlist(options);
        }

        /**
         * @param {PassphraseGeneratorOptions | null | undefined} [options]
         * @param {CryptoSource | null} [cryptoImpl]
         * @returns {PassphraseResult | GenerationFailure}
         */
        function generatePassphrase(options, cryptoImpl) {
            return new PassphraseGenerator(cryptoImpl).generate(options);
        }

        /**
         * @param {GenerateOptions | null | undefined} [options]
         * @param {CryptoSource | null} [cryptoImpl]
         * @returns {GenerationResult}
         */
        function generate(options, cryptoImpl) {
            var opts = options || {};
            return opts.mode === "passphrase" ? generatePassphrase(opts, cryptoImpl) : generatePassword(opts, cryptoImpl);
        }

        /**
         * @param {string} pwd
         * @returns {number}
         */
        function estimatePoolSize(pwd) {
            return EntropyCalculator.estimatePoolSize(pwd);
        }

        /**
         * @param {unknown} pwd
         * @param {StrengthOptions | null | undefined} [options]
         * @returns {StrengthResult | null}
         */
        function evaluateStrength(pwd, options) {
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
