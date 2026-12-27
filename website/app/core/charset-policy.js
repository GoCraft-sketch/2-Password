/* ============================================================
   2 Password — Character set policy
   Shared by the desktop app (Electron), the web app (PWA),
   and automated tests (Node.js). It does not depend on the DOM or network.
   ============================================================ */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js"));
    } else {
        /** @type {any} */ (root).PasswordCoreCharsetPolicy = factory(/** @type {any} */ (root).PasswordCoreConstants);
    }
})(
    typeof globalThis !== "undefined" ? globalThis : this,
    /** @param {import("../../types/shared/core-modules").CoreConstantsModule} constants */
    function (constants) {
        "use strict";

        /**
         * @typedef {import("../../types/shared/core").CharacterOptions} CharacterOptions
         * @typedef {import("../../types/shared/core").EnabledCharsetGroup} EnabledCharsetGroup
         */

        var CHARS = constants.CHARS;
        var SIMILAR = constants.SIMILAR;

        /* ---------- Character set policy ---------- */
        class CharsetPolicy {
            /**
             * @param {string} chars
             * @returns {string}
             */
            static filterSimilar(chars) {
                var result = "";
                for (var i = 0; i < chars.length; i++) {
                    if (SIMILAR.indexOf(chars[i]) === -1) result += chars[i];
                }
                return result;
            }

            /**
             * @param {CharacterOptions | null | undefined} [options]
             * @returns {EnabledCharsetGroup[]}
             */
            static enabledGroups(options) {
                var opts = options || {};
                /** @type {EnabledCharsetGroup[]} */
                var groups = [];
                var exclude = Boolean(opts.excludeSimilar);
                /** @type {Array<keyof typeof CHARS>} */
                var names = ["upper", "lower", "numbers", "symbols"];

                for (var i = 0; i < names.length; i++) {
                    var name = names[i];
                    if (!opts[name]) continue;
                    var chars = exclude ? CharsetPolicy.filterSimilar(CHARS[name]) : CHARS[name];
                    if (chars.length > 0) groups.push({ name: name, chars: chars });
                }

                return groups;
            }

            /**
             * @param {CharacterOptions | null | undefined} [options]
             * @returns {string}
             */
            static buildPool(options) {
                var groups = CharsetPolicy.enabledGroups(options);
                var pool = "";
                for (var i = 0; i < groups.length; i++) pool += groups[i].chars;
                return pool;
            }
        }

        /**
         * @param {CharacterOptions | null | undefined} [options]
         * @returns {EnabledCharsetGroup[]}
         */
        function getEnabledGroups(options) {
            return CharsetPolicy.enabledGroups(options);
        }

        /**
         * @param {CharacterOptions | null | undefined} [options]
         * @returns {string}
         */
        function buildPool(options) {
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
