/* ============================================================
   2 Password - Password generator
   Shared by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
import type { CryptoSource, GenerationFailure, PasswordGeneratorOptions, PasswordResult } from "../../types/shared/core";
import type {
    CoreCharsetPolicyModule,
    CoreConstantsModule,
    CoreEntropyCalculatorModule,
    CorePasswordGeneratorModule,
    CoreSecureRandomModule
} from "../../types/shared/core-modules";

declare const module: { exports: unknown } | undefined;
declare function require(id: string): unknown;

(function (
    root: typeof globalThis,
    factory: (
        constants: CoreConstantsModule,
        secureRandom: CoreSecureRandomModule,
        charsetPolicy: CoreCharsetPolicyModule,
        entropyCalculator: CoreEntropyCalculatorModule
    ) => CorePasswordGeneratorModule
) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(
            require("./constants.js") as CoreConstantsModule,
            require("./secure-random.js") as CoreSecureRandomModule,
            require("./charset-policy.js") as CoreCharsetPolicyModule,
            require("./entropy-calculator.js") as CoreEntropyCalculatorModule
        );
    } else {
        root.PasswordCorePasswordGenerator = factory(
            root.PasswordCoreConstants,
            root.PasswordCoreSecureRandom,
            root.PasswordCoreCharsetPolicy,
            root.PasswordCoreEntropyCalculator
        );
    }
})(
    typeof globalThis !== "undefined" ? globalThis : (this as unknown as typeof globalThis),
    function (
        constants: CoreConstantsModule,
        secureRandom: CoreSecureRandomModule,
        charsetPolicy: CoreCharsetPolicyModule,
        entropyCalculator: CoreEntropyCalculatorModule
    ): CorePasswordGeneratorModule {
        "use strict";

        const LIMITS = constants.LIMITS;
        const clampInt = constants.clampInt;
        const SecureRandom = secureRandom.SecureRandom;
        const CharsetPolicy = charsetPolicy.CharsetPolicy;
        const EntropyCalculator = entropyCalculator.EntropyCalculator;

        /* ---------- Password generation ---------- */
        class PasswordGenerator {
            random: InstanceType<CoreSecureRandomModule["SecureRandom"]>;

            constructor(cryptoImpl?: CryptoSource | null) {
                this.random = new SecureRandom(cryptoImpl);
            }

            generate(options?: PasswordGeneratorOptions | null): PasswordResult | GenerationFailure {
                const opts = options || {};
                const length = clampInt(opts.length, LIMITS.minLength, LIMITS.maxLength, LIMITS.defaultLength);
                const groups = CharsetPolicy.enabledGroups(opts);

                if (groups.length === 0) {
                    return { error: "NO_CHARSET" };
                }

                const pool = CharsetPolicy.buildPool(opts);
                const chars: string[] = [];

                // Ensure at least one character from every enabled set (as far as the length allows).
                const required = this.random.shuffle(groups.slice()).slice(0, Math.min(groups.length, length));
                for (let r = 0; r < required.length; r++) {
                    const groupChars = required[r].chars;
                    chars.push(groupChars[this.random.nextIndex(groupChars.length)]);
                }

                // The remaining characters are random from the combined set.
                while (chars.length < length) {
                    chars.push(pool[this.random.nextIndex(pool.length)]);
                }

                this.random.shuffle(chars);

                return {
                    password: chars.join(""),
                    length: length,
                    poolSize: pool.length,
                    groupsUsed: groups.length,
                    entropyBits: EntropyCalculator.forPassword(length, pool.length)
                };
            }
        }

        return {
            PasswordGenerator: PasswordGenerator
        };
    }
);
