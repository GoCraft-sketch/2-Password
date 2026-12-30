/* ============================================================
   2 Password - Unbiased secure random selection
   Shared by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
import type { CryptoSource } from "../../types/shared/core";
import type { CoreConstantsModule, CoreSecureRandomModule } from "../../types/shared/core-modules";

declare const module: { exports: unknown } | undefined;
declare function require(id: string): unknown;

(function (root: typeof globalThis, factory: (constants: CoreConstantsModule) => CoreSecureRandomModule) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js") as CoreConstantsModule);
    } else {
        root.PasswordCoreSecureRandom = factory(root.PasswordCoreConstants);
    }
})(
    typeof globalThis !== "undefined" ? globalThis : (this as unknown as typeof globalThis),
    function (constants: CoreConstantsModule): CoreSecureRandomModule {
        "use strict";

        const MAX_RANDOM = constants.MAX_RANDOM;

        /* ---------- Unbiased secure random selection ---------- */
        class SecureRandom {
            cryptoImpl: CryptoSource | null;

            constructor(cryptoImpl?: CryptoSource | null) {
                this.cryptoImpl = cryptoImpl || null;
            }

            #resolveCrypto(): CryptoSource | null {
                if (this.cryptoImpl) return this.cryptoImpl;
                if (typeof globalThis !== "undefined" && globalThis.crypto) return globalThis.crypto;
                return null;
            }

            /**
             * Returns an unbiased integer in [0, max). Rejects values beyond the
             * largest multiple of max within 2^32 so every value is equally likely.
             */
            nextIndex(max: number): number {
                if (typeof max !== "number" || !Number.isInteger(max) || max < 0 || max > MAX_RANDOM) {
                    throw new RangeError("max must be an integer between 0 and 2^32");
                }
                if (max <= 1) return 0;

                const cryptoObj = this.#resolveCrypto();
                if (!cryptoObj || typeof cryptoObj.getRandomValues !== "function") {
                    throw new Error("Secure random generator is unavailable");
                }

                const limit = Math.floor(MAX_RANDOM / max) * max;
                const buffer = new Uint32Array(1);
                let value: number;

                do {
                    cryptoObj.getRandomValues(buffer);
                    value = buffer[0];
                } while (value >= limit);

                return value % max;
            }

            /** In-place Fisher-Yates shuffle using the unbiased random source. */
            shuffle<T>(list: T[]): T[] {
                for (let i = list.length - 1; i > 0; i--) {
                    const j = this.nextIndex(i + 1);
                    const temp = list[i];
                    list[i] = list[j];
                    list[j] = temp;
                }
                return list;
            }
        }

        function secureRandomIndex(max: number, cryptoImpl?: CryptoSource | null): number {
            return new SecureRandom(cryptoImpl).nextIndex(max);
        }

        function shuffle<T>(list: T[], cryptoImpl?: CryptoSource | null): T[] {
            return new SecureRandom(cryptoImpl).shuffle(list);
        }

        return {
            MAX_RANDOM: MAX_RANDOM,
            SecureRandom: SecureRandom,
            secureRandomIndex: secureRandomIndex,
            shuffle: shuffle
        };
    }
);
