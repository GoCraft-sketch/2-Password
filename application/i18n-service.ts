"use strict";

/**
 * Application-layer localization service.
 *
 * Wraps the shared `src/i18n.js` dictionary module so the main process keeps an
 * explicit current language instead of a loose global variable. The renderer
 * and PWA continue using `src/i18n.js` directly.
 */

import type { I18nModule } from "../types/shared/facades.js";
import type { LanguageCode } from "../types/shared/settings.js";

const defaultI18n = require("../src/i18n.js") as I18nModule;

export interface Translator {
    normalize(lang: string): LanguageCode;
    t(lang: string, key: string, vars?: Record<string, string | number>): string;
    isRtl?: (lang: string) => boolean;
}

export class I18nService {
    #translator: Translator;
    #language: LanguageCode;

    constructor(options: { language?: string | null; translator?: Translator } = {}) {
        this.#translator = options.translator || defaultI18n;
        this.#language = this.#translator.normalize(typeof options.language === "string" ? options.language : "ar");
    }

    get language(): LanguageCode {
        return this.#language;
    }

    /**
     * Normalizes and stores the active UI language.
     */
    setLanguage(language: string | null | undefined): LanguageCode {
        this.#language = this.#translator.normalize(typeof language === "string" ? language : "ar");
        return this.#language;
    }

    /**
     * Translates a key using the active language.
     */
    t(key: string, vars?: Record<string, string | number>): string {
        return this.#translator.t(this.#language, key, vars);
    }

    /**
     * Alias for callers that prefer an explicit translation verb.
     */
    translate(key: string, vars?: Record<string, string | number>): string {
        return this.t(key, vars);
    }

    /**
     * Returns whether the active language is right-to-left.
     */
    isRtl(): boolean {
        if (typeof this.#translator.isRtl === "function") {
            return this.#translator.isRtl(this.#language);
        }
        return this.#language === "ar" || this.#language === "ar-TN";
    }
}
