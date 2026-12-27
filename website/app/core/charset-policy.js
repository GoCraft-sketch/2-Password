(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./constants.js"));
    }
    else {
        root.PasswordCoreCharsetPolicy = factory(root.PasswordCoreConstants);
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function (constants) {
    "use strict";
    const CHARS = constants.CHARS;
    const SIMILAR = constants.SIMILAR;
    /* ---------- Character set policy ---------- */
    class CharsetPolicy {
        static filterSimilar(chars) {
            let result = "";
            for (let i = 0; i < chars.length; i++) {
                if (SIMILAR.indexOf(chars[i]) === -1)
                    result += chars[i];
            }
            return result;
        }
        static enabledGroups(options) {
            const opts = options || {};
            const groups = [];
            const exclude = Boolean(opts.excludeSimilar);
            const names = ["upper", "lower", "numbers", "symbols"];
            for (let i = 0; i < names.length; i++) {
                const name = names[i];
                if (!opts[name])
                    continue;
                const chars = exclude ? CharsetPolicy.filterSimilar(CHARS[name]) : CHARS[name];
                if (chars.length > 0)
                    groups.push({ name: name, chars: chars });
            }
            return groups;
        }
        static buildPool(options) {
            const groups = CharsetPolicy.enabledGroups(options);
            let pool = "";
            for (let i = 0; i < groups.length; i++)
                pool += groups[i].chars;
            return pool;
        }
    }
    function getEnabledGroups(options) {
        return CharsetPolicy.enabledGroups(options);
    }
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
});
