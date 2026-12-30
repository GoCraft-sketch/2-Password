/* ============================================================
   2 Password - Entropy calculator
   Shared by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
import type { CoreConstantsModule, CoreEntropyCalculatorModule } from "../../types/shared/core-modules";

declare const module: { exports: unknown } | undefined;
declare function require(id: string): unknown;

(function (root: typeof globalThis, factory: (constants: CoreConstantsModule) => CoreEntropyCalculatorModule) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js") as CoreConstantsModule);
    } else {
        root.PasswordCoreEntropyCalculator = factory(root.PasswordCoreConstants);
    }
})(
    typeof globalThis !== "undefined" ? globalThis : (this as unknown as typeof globalThis),
    function (constants: CoreConstantsModule): CoreEntropyCalculatorModule {
        "use strict";

        const CHARS = constants.CHARS;

        /* ---------- Entropy ---------- */
        class EntropyCalculator {
            static forPassword(length: number, poolSize: number): number {
                return Math.round(length * Math.log2(poolSize));
            }

            static forPassphrase(wordCount: number, wordlistSize: number): number {
                return Math.round(wordCount * Math.log2(wordlistSize));
            }

            static estimatePoolSize(pwd: string): number {
                let pool = 0;
                if (/[a-z]/.test(pwd)) pool += 26;
                if (/[A-Z]/.test(pwd)) pool += 26;
                if (/[0-9]/.test(pwd)) pool += 10;
                if (/[\u0600-\u06FF]/.test(pwd)) pool += 28;
                if (/[^A-Za-z0-9\u0600-\u06FF\s]/.test(pwd)) pool += CHARS.symbols.length;
                if (/\s/.test(pwd)) pool += 1;
                return Math.max(pool, 1);
            }
        }

        return {
            EntropyCalculator: EntropyCalculator
        };
    }
);
