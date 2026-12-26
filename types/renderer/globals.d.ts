/**
 * Renderer / PWA boundary declarations (browser globals).
 *
 * Only files listed by `tsconfig.renderer.json` are visible in this scope:
 * the DOM libs and `types/renderer` + `types/shared`; Node.js and Electron
 * main-process types are intentionally absent.
 */

import type { PasswordGeneratorBridge } from "../shared/ipc";

declare global {
    interface Window {
        /** Shared generation core (`src/core.js`). */
        PasswordCore: typeof import("../../src/core.js");
        /** Shared localization module (`src/i18n.js`). */
        PasswordI18N: typeof import("../../src/i18n.js");
        /** Shared clipboard auto-clear policy (`src/clipboard-policy.js`). */
        ClipboardPolicy: typeof import("../../src/clipboard-policy.js");
        /** Desktop preload bridge; undefined in the web app (PWA). */
        passwordGenerator?: PasswordGeneratorBridge;
    }
}

export {};
