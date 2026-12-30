import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import type { I18nModule, LanguageEntry } from "../types/shared/facades.js";

const require = createRequire(import.meta.url);
const I18N = require("../src/i18n.js") as I18nModule;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const EXPECTED: LanguageEntry[] = [
    { code: "ar", label: "عربي", flag: "flags/eg.svg", rtl: true },
    { code: "en", label: "English", flag: "flags/us.svg", rtl: false },
    { code: "zh", label: "中文", flag: "flags/cn.svg", rtl: false },
    { code: "de", label: "Deutsch", flag: "flags/de.svg", rtl: false },
    { code: "tr", label: "Türkçe", flag: "flags/tr.svg", rtl: false },
    { code: "fr", label: "Français", flag: "flags/fr.svg", rtl: false },
    { code: "ar-TN", label: "تونسي", flag: "flags/tn.svg", rtl: true },
    { code: "es", label: "Español", flag: "flags/es.svg", rtl: false },
    { code: "hi", label: "हिन्दी", flag: "flags/in.svg", rtl: false },
    { code: "eo", label: "Esperanto", flag: "flags/eo.svg", rtl: false }
];

function placeholders(text: unknown): string[] {
    return [...String(text).matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
}

test("exposes exactly the 10 supported languages in display order", () => {
    assert.deepEqual(
        I18N.LANGUAGES.map((entry) => ({ ...entry })),
        EXPECTED
    );
});

test("normalize maps aliases and falls back to Arabic for unknown input", () => {
    for (const { code } of EXPECTED) {
        assert.equal(I18N.normalize(code), code);
        assert.equal(I18N.getLanguage(code).code, code);
    }
    assert.equal(I18N.normalize("tn"), "ar-TN");
    assert.equal(I18N.normalize("aeb"), "ar-TN");
    assert.equal(I18N.normalize("ar-TN"), "ar-TN");
    assert.equal(I18N.normalize("ar_EG"), "ar");
    assert.equal(I18N.normalize("fr-CA"), "ar");
    assert.equal(I18N.normalize(""), "ar");
    assert.equal(I18N.normalize(undefined), "ar");
    assert.equal(I18N.normalize(null), "ar");
    assert.equal(I18N.getLanguage("unknown").code, "ar");
});

test("only Arabic and Tunisian are right-to-left", () => {
    for (const { code, rtl } of EXPECTED) {
        assert.equal(I18N.isRtl(code), rtl, `direction for ${code}`);
    }
    assert.equal(I18N.isRtl("tn"), true);
    assert.equal(I18N.isRtl("xx"), true);
    assert.equal(I18N.isRtl("en"), false);
});

test("every language dictionary is complete and non-empty", () => {
    const baseKeys = Object.keys(I18N.STRINGS.ar).sort();
    const basePlaceholders = new Map(baseKeys.map((key) => [key, placeholders(I18N.STRINGS.ar[key])]));

    assert.deepEqual(Object.keys(I18N.STRINGS).sort(), EXPECTED.map((entry) => entry.code).sort());

    for (const { code } of EXPECTED) {
        const dict = I18N.STRINGS[code];
        assert.ok(dict && typeof dict === "object", `missing dictionary for ${code}`);
        assert.deepEqual(Object.keys(dict).sort(), baseKeys, `key mismatch in ${code}`);

        for (const key of baseKeys) {
            const value = dict[key];
            assert.equal(typeof value, "string", `${code}.${key} must be a string`);
            if (key === "copyNoAutoClearNote") {
                // Intentionally blank: no hint is shown when auto-clear is disabled.
                assert.equal(value, "", `${code}.${key} must stay blank`);
                continue;
            }
            assert.ok(value.trim().length > 0, `${code}.${key} is empty`);
            assert.equal(value, value.trim(), `${code}.${key} has leading/trailing whitespace`);
            assert.deepEqual(placeholders(value), basePlaceholders.get(key), `placeholder mismatch in ${code}.${key}`);
            assert.ok(!/\uFFFD/.test(value), `${code}.${key} contains a replacement character`);
        }
    }

    // Each language must actually be translated: most strings should differ from Arabic.
    const arabic = I18N.STRINGS.ar;
    for (const { code } of EXPECTED) {
        if (code === "ar") continue;
        const dict = I18N.STRINGS[code];
        const translated = baseKeys.filter((key) => dict[key] !== arabic[key]).length;
        assert.ok(translated > baseKeys.length * 0.7, `${code} looks mostly untranslated (${translated}/${baseKeys.length})`);
    }
    for (const code of ["zh", "de", "tr", "fr", "ar-TN", "es", "hi", "eo"] as const) {
        const dict = I18N.STRINGS[code];
        const translated = baseKeys.filter((key) => dict[key] !== I18N.STRINGS.en[key]).length;
        assert.ok(translated > baseKeys.length * 0.5, `${code} looks copied from English (${translated}/${baseKeys.length})`);
    }
});

test("translation lookup interpolates variables and falls back safely", () => {
    assert.equal(I18N.t("en", "pageTitle"), "2 Password — Password Generator & Strength Checker");
    assert.equal(I18N.t("unknown", "pageTitle"), I18N.t("ar", "pageTitle"));
    assert.equal(I18N.t("en", "definitelyMissingKey"), "definitelyMissingKey");

    const vars = { index: 3, bits: 128, version: "9.9.9" };
    assert.equal(I18N.t("en", "copyBtnAria", vars), "Copy result 3");
    assert.equal(I18N.t("en", "entropyBadge", vars), "Entropy: 128 bits");
    assert.equal(I18N.t("en", "updateNotAvailableDetail", vars), "You are using the latest version (9.9.9).");

    const keysWithVars = Object.keys(I18N.STRINGS.en).filter((key) => placeholders(I18N.STRINGS.en[key]).length > 0);
    assert.ok(keysWithVars.length >= 3, "expected strings with {placeholders}");
    for (const key of keysWithVars) {
        for (const { code } of EXPECTED) {
            const value = I18N.t(code, key, vars);
            assert.ok(!/\{[a-zA-Z0-9_]+\}/.test(value), `unreplaced placeholder in ${code}.${key}: ${value}`);
        }
    }
});

test("interpolation escapes placeholder metacharacters and keeps replacement text literal", () => {
    // Replacement strings containing special "$" patterns must be inserted verbatim.
    assert.equal(I18N.t("en", "entropyBadge", { bits: "$& $1 $$ $`" }), "Entropy: $& $1 $$ $` bits");
    assert.equal(I18N.t("en", "copyBtnAria", { index: "$&" }), "Copy result $&");

    // Regex metacharacters in variable names must neither throw nor act as a pattern.
    assert.equal(I18N.t("en", "entropyBadge", { ".*": 1, bits: 64 }), "Entropy: 64 bits");
    assert.equal(I18N.t("en", "entropyBadge", { "(bits)": 1, bits: 64 }), "Entropy: 64 bits");
});

test("each language uses its own script and native name", () => {
    const scriptChecks: Record<string, RegExp> = {
        ar: /[\u0600-\u06FF]/,
        "ar-TN": /[\u0600-\u06FF]/,
        en: /[A-Za-z]/,
        zh: /[\u4E00-\u9FFF]/,
        de: /[A-Za-zÄÖÜäöüß]/,
        tr: /[A-Za-zÇĞİÖŞÜçğıöşü]/,
        fr: /[A-Za-zÀ-ÿ]/,
        es: /[A-Za-zÁÉÍÓÚÑáéíóúñ¿¡]/,
        hi: /[\u0900-\u097F]/,
        eo: /[A-Za-zĈĜĤĴŜŬĉĝĥĵŝŭ]/
    };
    for (const { code, label } of EXPECTED) {
        const dict = I18N.STRINGS[code];
        const sample = [dict.pageTitle, dict.copyBtn, dict.generateBtn, dict.settingsBtnAria].join(" ");
        assert.match(sample, scriptChecks[code], `${code} does not use its expected script`);
        assert.match(label, scriptChecks[code], `${code} native label is not in its script`);
    }
    // Tunisian must be distinct from standard Arabic.
    const differing = Object.keys(I18N.STRINGS.ar).filter((key) => I18N.STRINGS["ar-TN"][key] !== I18N.STRINGS.ar[key]).length;
    assert.ok(differing > 20, `Tunisian dictionary is too close to Arabic (${differing} differing keys)`);
});

test("all language flags exist as valid SVG files", () => {
    for (const { code, flag } of EXPECTED) {
        const file = path.join(root, "src", flag);
        assert.ok(fs.existsSync(file), `missing flag for ${code}: ${flag}`);
        const svg = fs.readFileSync(file, "utf8");
        assert.match(svg, /<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, `${flag} is not valid SVG`);
        assert.match(svg, /viewBox="/, `${flag} has no viewBox`);
    }
});

test("apply() sets lang/dir and translates DOM attributes", () => {
    const makeNode = (attrs: Record<string, string>) => ({
        attrs: { ...attrs },
        textContent: "",
        getAttribute(name: string): string | null {
            return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
        },
        setAttribute(name: string, value: string): void {
            this.attrs[name] = String(value);
        }
    });
    const textNode = makeNode({ "data-i18n": "generateBtn" });
    const placeholderNode = makeNode({ "data-i18n-placeholder": "checkPlaceholder" });
    const ariaNode = makeNode({ "data-i18n-aria-label": "langToggleAria" });
    const titleNode = makeNode({ "data-i18n-title": "langToggleAria" });
    const doc = {
        documentElement: { lang: "", dir: "" },
        querySelectorAll(selector: string) {
            if (selector === "[data-i18n]") return [textNode];
            if (selector === "[data-i18n-placeholder]") return [placeholderNode];
            if (selector === "[data-i18n-aria-label]") return [ariaNode];
            if (selector === "[data-i18n-title]") return [titleNode];
            return [];
        }
    };

    assert.equal(I18N.apply("tn", doc), "ar-TN");
    assert.equal(doc.documentElement.lang, "ar-TN");
    assert.equal(doc.documentElement.dir, "rtl");
    assert.equal(textNode.textContent, I18N.STRINGS["ar-TN"].generateBtn);
    assert.equal(placeholderNode.attrs.placeholder, I18N.STRINGS["ar-TN"].checkPlaceholder);
    assert.equal(ariaNode.attrs["aria-label"], I18N.STRINGS["ar-TN"].langToggleAria);
    assert.equal(titleNode.attrs.title, I18N.STRINGS["ar-TN"].langToggleAria);

    assert.equal(I18N.apply("zh", doc), "zh");
    assert.equal(doc.documentElement.lang, "zh");
    assert.equal(doc.documentElement.dir, "ltr");
    assert.equal(textNode.textContent, I18N.STRINGS.zh.generateBtn);

    assert.equal(I18N.apply("eo", doc), "eo");
    assert.equal(doc.documentElement.dir, "ltr");
    assert.equal(textNode.textContent, I18N.STRINGS.eo.generateBtn);
});
