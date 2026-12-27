/**
 * Renderer / PWA boundary declarations (browser globals).
 *
 * Only files listed by `tsconfig.renderer.json` are visible in this scope:
 * the DOM libs and `types/renderer` + `types/shared`; Node.js and Electron
 * main-process types are intentionally absent.
 */

import type { ClipboardPolicyModule, I18nModule, PasswordCoreFacade } from "../shared/facades";
import type { PasswordGeneratorBridge } from "../shared/ipc";

declare global {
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
