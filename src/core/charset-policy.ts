/* ============================================================
   2 Password - Character set policy
   Shared by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
import type { CharacterOptions, EnabledCharsetGroup } from "../../types/shared/core";
import type { CoreCharsetPolicyModule, CoreConstantsModule } from "../../types/shared/core-modules";

declare const module: { exports: unknown } | undefined;
declare function require(id: string): unknown;

(function (root: typeof globalThis, factory: (constants: CoreConstantsModule) => CoreCharsetPolicyModule) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js") as CoreConstantsModule);
    } else {
        root.PasswordCoreCharsetPolicy = factory(root.PasswordCoreConstants);
    }
})(
    typeof globalThis !== "undefined" ? globalThis : (this as unknown as typeof globalThis),
    function (constants: CoreConstantsModule): CoreCharsetPolicyModule {
        "use strict";

        const CHARS = constants.CHARS;
        const SIMILAR = constants.SIMILAR;

        /* ---------- Character set policy ---------- */
        class CharsetPolicy {
            static filterSimilar(chars: string): string {
                let result = "";
                for (let i = 0; i < chars.length; i++) {
                    if (SIMILAR.indexOf(chars[i]) === -1) result += chars[i];
                }
                return result;
            }

            static enabledGroups(options?: CharacterOptions | null): EnabledCharsetGroup[] {
                const opts = options || {};
                const groups: EnabledCharsetGroup[] = [];
                const exclude = Boolean(opts.excludeSimilar);
                const names: Array<keyof typeof CHARS> = ["upper", "lower", "numbers", "symbols"];

                for (let i = 0; i < names.length; i++) {
                    const name = names[i];
                    if (!opts[name]) continue;
                    const chars = exclude ? CharsetPolicy.filterSimilar(CHARS[name]) : CHARS[name];
                    if (chars.length > 0) groups.push({ name: name, chars: chars });
                }

                return groups;
            }

            static buildPool(options?: CharacterOptions | null): string {
                const groups = CharsetPolicy.enabledGroups(options);
                let pool = "";
                for (let i = 0; i < groups.length; i++) pool += groups[i].chars;
                return pool;
            }
        }

        function getEnabledGroups(options?: CharacterOptions | null): EnabledCharsetGroup[] {
            return CharsetPolicy.enabledGroups(options);
        }

        function buildPool(options?: CharacterOptions | null): string {
            return CharsetPolicy.buildPool(options);
        }

        return {
            CHARS: CHARS,
            SIMILAR: SIMILAR,
            CharsetPolicy: CharsetPolicy,
            getEnabledGroups: getEnabledGroups,
            buildPool: buildPool
        };
    }
);
