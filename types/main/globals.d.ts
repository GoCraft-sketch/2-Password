/**
 * Electron Main-process boundary declarations.
 *
 * Only files listed by `tsconfig.main.json` (main.js, preload.js,
 * settings-store.js, shared Node-safe modules, types/shared and types/main)
 * are visible in this scope. The renderer DOM types are intentionally absent.
 */

// `src/i18n.js` is shared with the browser/PWA and only touches `document`
// behind `typeof document !== "undefined"`. Declaring it as `unknown` keeps the
// main-process scope DOM-free while allowing that defensive guard to type-check.
declare const document: unknown;
