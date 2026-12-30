/* ============================================================
   2 Password — Strength estimator
   Shared by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
import type { StrengthLevelKey, StrengthOptions, StrengthResult } from "../../types/shared/core";
import type { CoreConstantsModule, CoreEntropyCalculatorModule, CoreStrengthEstimatorModule } from "../../types/shared/core-modules";

declare const module: { exports: unknown } | undefined;
declare function require(id: string): unknown;

(function (
    root: typeof globalThis,
    factory: (constants: CoreConstantsModule, entropyCalculator: CoreEntropyCalculatorModule) => CoreStrengthEstimatorModule
) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(
            require("./constants.js") as CoreConstantsModule,
            require("./entropy-calculator.js") as CoreEntropyCalculatorModule
        );
    } else {
        root.PasswordCoreStrengthEstimator = factory(root.PasswordCoreConstants, root.PasswordCoreEntropyCalculator);
    }
})(
    typeof globalThis !== "undefined" ? globalThis : (this as unknown as typeof globalThis),
    function (constants: CoreConstantsModule, entropyCalculator: CoreEntropyCalculatorModule): CoreStrengthEstimatorModule {
        "use strict";

        const EntropyCalculator = entropyCalculator.EntropyCalculator;

        // Very common passwords (exact match after lowercasing)
        const COMMON_PASSWORDS: readonly string[] = Object.freeze([
            "password",
            "password1",
            "password123",
            "password1234",
            "passw0rd",
            "p@ssw0rd",
            "p@ssword",
            "123456",
            "1234567",
            "12345678",
            "123456789",
            "1234567890",
            "12345",
            "1234",
            "12345678910",
            "111111",
            "1111111",
            "11111111",
            "000000",
            "0000000",
            "666666",
            "888888",
            "654321",
            "123321",
            "qwerty",
            "qwerty123",
            "qwertyuiop",
            "asdfgh",
            "asdfghjkl",
            "zxcvbnm",
            "qazwsx",
            "1q2w3e4r",
            "1qaz2wsx",
            "zaq12wsx",
            "q1w2e3r4",
            "abc123",
            "abcd1234",
            "abc12345",
            "a1b2c3",
            "letmein",
            "welcome",
            "welcome1",
            "admin",
            "admin123",
            "administrator",
            "root",
            "toor",
            "guest",
            "login",
            "master",
            "monkey",
            "dragon",
            "football",
            "baseball",
            "iloveyou",
            "sunshine",
            "princess",
            "trustno1",
            "starwars",
            "whatever",
            "superman",
            "batman",
            "freedom",
            "hello",
            "hello123",
            "changeme",
            "secret",
            "test",
            "test123",
            "user",
            "user123",
            "pass",
            "pass123",
            "mypassword",
            "mysecret",
            "access",
            "shadow",
            "michael",
            "jordan",
            "charlie",
            "donald",
            "كلمةالسر",
            "كلمةالمرور",
            "كلمةالسر123",
            "كلمةالمرور123",
            "محمد",
            "احمد",
            "أحمد",
            "محمود",
            "عبدالله",
            "الله",
            "مصر",
            "السعودية",
            "الرياض",
            "جدة",
            "اهلا",
            "أهلا",
            "مرحبا",
            "سري"
        ]);

        // Common words penalized when they appear inside a password (longer than 3 characters)
        const COMMON_WORDS: readonly string[] = Object.freeze([
            "password",
            "passw0rd",
            "admin",
            "welcome",
            "letmein",
            "qwerty",
            "asdf",
            "zxcv",
            "iloveyou",
            "sunshine",
            "princess",
            "football",
            "baseball",
            "dragon",
            "monkey",
            "master",
            "secret",
            "michael",
            "jordan",
            "charlie",
            "superman",
            "batman",
            "login",
            "guest",
            "كلمة",
            "السر",
            "المرور",
            "الله",
            "محمد",
            "احمد",
            "أحمد",
            "محمود",
            "عبدالله",
            "مصر"
        ]);

        const SEQUENCES: readonly string[] = Object.freeze([
            "abcdefghijklmnopqrstuvwxyz",
            "0123456789",
            "qwertyuiop",
            "asdfghjkl",
            "zxcvbnm",
            "1qaz2wsx",
            "zaq12wsx"
        ]);

        /* ---------- Strength evaluation ---------- */
        class StrengthEstimator {
            static hasSequenceRun(pwd: string): boolean {
                const lower = pwd.toLowerCase();
                for (let s = 0; s < SEQUENCES.length; s++) {
                    const seq = SEQUENCES[s];
                    for (let i = 0; i + 4 <= seq.length; i++) {
                        const part = seq.slice(i, i + 4);
                        if (lower.indexOf(part) !== -1) return true;
                        if (lower.indexOf(part.split("").reverse().join("")) !== -1) return true;
                    }
                }
                return false;
            }

            evaluate(pwd: unknown, options?: StrengthOptions | null): StrengthResult | null {
                if (typeof pwd !== "string" || pwd.length === 0) return null;

                const opts = options || {};
                const len = pwd.length;
                const lower = pwd.toLowerCase();
                let score = 0;

                // Length
                if (len >= 8) score += 10;
                if (len >= 12) score += 15;
                if (len >= 16) score += 15;
                if (len >= 24) score += 15;
                if (len >= 32) score += 10;
                if (len >= 48) score += 10;
                if (len >= 60) score += 5;

                // Character-set variety
                const hasUpper = /[A-Z]/.test(pwd);
                const hasLower = /[a-z]/.test(pwd);
                const hasNumber = /[0-9]/.test(pwd);
                // Treat every character that is not a Latin letter, digit, Arabic letter, or space as a symbol.
                const hasSymbol = /[^A-Za-z0-9\u0600-\u06FF\s]/.test(pwd);

                if (hasUpper) score += 8;
                if (hasLower) score += 8;
                if (hasNumber) score += 8;
                if (hasSymbol) score += 12;
                if (hasUpper && hasLower && hasNumber && hasSymbol) score += 10;

                // Weak-pattern penalties
                if (len < 6) score -= 15;
                if (/^(.)\1+$/.test(pwd)) score -= 30;
                if (/^\d+$/.test(pwd)) score -= 20;
                if (/^[a-zA-Z]+$/.test(pwd)) score -= 10;
                if (/(.)\1{2,}/.test(pwd)) score -= 10;
                if (/^(123|abc|qwe|password|admin|111|000)/i.test(pwd)) score -= 25;

                const isCommon = COMMON_PASSWORDS.indexOf(lower) !== -1;
                if (isCommon) score -= 45;

                let wordHits = 0;
                for (let w = 0; w < COMMON_WORDS.length && wordHits < 2; w++) {
                    if (lower.indexOf(COMMON_WORDS[w]) !== -1) {
                        score -= 20;
                        wordHits++;
                    }
                }

                if (StrengthEstimator.hasSequenceRun(pwd)) score -= 15;
                if (/(19|20)\d{2}/.test(pwd) && len <= 12) score -= 8;

                score = Math.max(0, Math.min(100, Math.round(score)));

                let level: number;
                let levelKey: StrengthLevelKey;
                if (score < 30) {
                    level = 0;
                    levelKey = "veryWeak";
                } else if (score < 50) {
                    level = 1;
                    levelKey = "weak";
                } else if (score < 70) {
                    level = 2;
                    levelKey = "fair";
                } else if (score < 85) {
                    level = 3;
                    levelKey = "strong";
                } else {
                    level = 4;
                    levelKey = "veryStrong";
                }

                let bits: number;
                if (typeof opts.bits === "number" && Number.isFinite(opts.bits)) {
                    bits = Math.max(0, Math.round(opts.bits));
                } else {
                    bits = Math.round(len * Math.log2(EntropyCalculator.estimatePoolSize(pwd)));
                }

                return {
                    score: score,
                    level: level,
                    levelKey: levelKey,
                    bits: bits,
                    isCommon: isCommon
                };
            }
        }

        return {
            StrengthEstimator: StrengthEstimator
        };
    }
);
