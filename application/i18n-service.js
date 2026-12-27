"use strict";

/**
 * Application-layer localization service.
 *
 * Wraps the shared `src/i18n.js` dictionary module so the main process keeps an
 * explicit current language instead of a loose global variable. The renderer
 * and PWA continue using `src/i18n.js` directly.
 */

const defaultI18n = require("../src/i18n.js");

/**
 * @typedef {import("../types/shared/settings").LanguageCode} LanguageCode
 * @typedef {{
 *     normalize(lang: string): LanguageCode,
 *     t(lang: string, key: string, vars?: Record<string, string | number>): string,
 *     isRtl?: (lang: string) => boolean
 * }} Translator
 */

class I18nService {
    /** @type {Translator} */
    #translator;
    /** @type {LanguageCode} */
    #language;

    /**
     * @param {{ language?: string | null, translator?: Translator }} [options]
     */
    constructor(options = {}) {
        this.#translator = options.translator || /** @type {Translator} */ (defaultI18n);
        this.#language = this.#translator.normalize(typeof options.language === "string" ? options.language : "ar");
    }

    /** @returns {LanguageCode} */
    get language() {
        return this.#language;
    }

    /**
     * Normalizes and stores the active UI language.
     *
     * @param {string | null | undefined} language
     * @returns {LanguageCode}
     */
    setLanguage(language) {
        this.#language = this.#translator.normalize(typeof language === "string" ? language : "ar");
        return this.#language;
    }

    /**
     * Translates a key using the active language.
     *
     * @param {string} key
     * @param {Record<string, string | number>} [vars]
     * @returns {string}
     */
    t(key, vars) {
        return this.#translator.t(this.#language, key, vars);
    }

    /**
     * Alias for callers that prefer an explicit translation verb.
     *
     * @param {string} key
     * @param {Record<string, string | number>} [vars]
     * @returns {string}
     */
    translate(key, vars) {
        return this.t(key, vars);
    }

    /**
     * Returns whether the active language is right-to-left.
     *
     * @returns {boolean}
     */
    isRtl() {
        if (typeof this.#translator.isRtl === "function") {
            return this.#translator.isRtl(this.#language);
        }
        return this.#language === "ar" || this.#language === "ar-TN";
    }
}

module.exports = {
    I18nService
};
