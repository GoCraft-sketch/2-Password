/**
 * Renderer / PWA boundary declarations (browser globals).
 *
 * Only files listed by `tsconfig.renderer.json` are visible in this scope:
 * the DOM libs and `types/renderer` + `types/shared`; Node.js and Electron
 * main-process types are intentionally absent.
 */

import type {
    CoreCharsetPolicyModule,
    CoreConstantsModule,
    CoreEntropyCalculatorModule,
    CorePassphraseGeneratorModule,
    CorePasswordGeneratorModule,
    CoreSecureRandomModule,
    CoreStrengthEstimatorModule
} from "../shared/core-modules";
import type { ClipboardPolicyModule, I18nModule, PasswordCoreFacade } from "../shared/facades";
import type { PasswordGeneratorBridge } from "../shared/ipc";

declare global {
    /**
     * Browser globals published by the UMD modules under `src/` and `src/core/`.
     * The modules themselves declare the CommonJS `module`/`require` shims they use.
     */
    /** Shared generation core modules (`src/core.js` and `src/core/*.js`). */
    var PasswordCore: PasswordCoreFacade;
    var PasswordCoreConstants: CoreConstantsModule;
    var PasswordCoreSecureRandom: CoreSecureRandomModule;
    var PasswordCoreCharsetPolicy: CoreCharsetPolicyModule;
    var PasswordCoreEntropyCalculator: CoreEntropyCalculatorModule;
    var PasswordCorePasswordGenerator: CorePasswordGeneratorModule;
    var PasswordCorePassphraseGenerator: CorePassphraseGeneratorModule;
    var PasswordCoreStrengthEstimator: CoreStrengthEstimatorModule;
    /** Shared localization module (`src/i18n.js`). */
    var PasswordI18N: I18nModule;
    /** Shared clipboard auto-clear policy (`src/clipboard-policy.js`). */
    var ClipboardPolicy: ClipboardPolicyModule;
    /** EFF Diceware wordlist (`src/wordlist.js`); absent until that script loads. */
    var TWO_PASSWORD_WORDS: string[] | undefined;

    interface Window {
        /** Shared generation core (`src/core.js`). */
        PasswordCore: PasswordCoreFacade;
        /** Shared localization module (`src/i18n.js`). */
        PasswordI18N: I18nModule;
        /** Shared clipboard auto-clear policy (`src/clipboard-policy.js`). */
        ClipboardPolicy: ClipboardPolicyModule;
        /** Desktop preload bridge; undefined in the web app (PWA). */
        passwordGenerator?: PasswordGeneratorBridge;
    }
}

export {};
