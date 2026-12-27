(function (root, factory) {
    if (typeof module === "object" && module && module.exports) {
        module.exports = factory({
            constants: require("./core/constants.js"),
            secureRandom: require("./core/secure-random.js"),
            charsetPolicy: require("./core/charset-policy.js"),
            entropyCalculator: require("./core/entropy-calculator.js"),
            passwordGenerator: require("./core/password-generator.js"),
            passphraseGenerator: require("./core/passphrase-generator.js"),
            strengthEstimator: require("./core/strength-estimator.js")
        });
    }
    else {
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
})(typeof globalThis !== "undefined" ? globalThis : this, function (parts) {
    "use strict";
    const coreParts = parts;
    const constants = coreParts.constants;
    const secureRandom = coreParts.secureRandom;
    const charsetPolicy = coreParts.charsetPolicy;
    const entropyCalculator = coreParts.entropyCalculator;
    const passwordGenerator = coreParts.passwordGenerator;
    const passphraseGenerator = coreParts.passphraseGenerator;
    const strengthEstimator = coreParts.strengthEstimator;
    const SecureRandom = secureRandom.SecureRandom;
    const CharsetPolicy = charsetPolicy.CharsetPolicy;
    const EntropyCalculator = entropyCalculator.EntropyCalculator;
    const PasswordGenerator = passwordGenerator.PasswordGenerator;
    const PassphraseGenerator = passphraseGenerator.PassphraseGenerator;
    const StrengthEstimator = strengthEstimator.StrengthEstimator;
    function generatePassword(options, cryptoImpl) {
        return new PasswordGenerator(cryptoImpl).generate(options);
    }
    function getWordlist(options) {
        return PassphraseGenerator.resolveWordlist(options);
    }
    function generatePassphrase(options, cryptoImpl) {
        return new PassphraseGenerator(cryptoImpl).generate(options);
    }
    function generate(options, cryptoImpl) {
        const opts = options || {};
        return opts.mode === "passphrase" ? generatePassphrase(opts, cryptoImpl) : generatePassword(opts, cryptoImpl);
    }
    function estimatePoolSize(pwd) {
        return EntropyCalculator.estimatePoolSize(pwd);
    }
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
});
