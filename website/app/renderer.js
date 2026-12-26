/* ============================================================
   2 Password — Interface code (Renderer)
   Shared by the desktop app (Electron) and the web app (PWA).
   This file does not access the internet; all operations happen locally.
   ============================================================ */
(function () {
    "use strict";

    /**
     * @typedef {import("../types/shared/settings").RendererSettings} RendererSettings
     * @typedef {import("../types/shared/settings").SettingsPatch} SettingsPatch
     * @typedef {import("../types/shared/settings").LanguageCode} LanguageCode
     * @typedef {import("../types/shared/settings").ThemeSetting} ThemeSetting
     * @typedef {import("../types/shared/settings").Separator} Separator
     * @typedef {import("../types/shared/settings").BatchCount} BatchCount
     * @typedef {import("../types/shared/settings").BooleanSettingKey} BooleanSettingKey
     * @typedef {import("../types/shared/core").GenerateOptions} GenerateOptions
     * @typedef {import("../types/shared/core").GenerationFailure} GenerationFailure
     * @typedef {import("../types/shared/core").GenerationSuccess} GenerationSuccess
     * @typedef {import("../types/shared/core").ClipboardClearResult} ClipboardClearResult
     * @typedef {{ password: string, entropyBits: number | null }} BatchEntry
     * @typedef {HTMLButtonElement & { _resetTimer?: ReturnType<typeof setTimeout> | null }} CopyButton
     * @typedef {{
     *     settingsBtn: HTMLButtonElement,
     *     langToggle: HTMLButtonElement,
     *     langSwitcher: HTMLElement,
     *     langMenu: HTMLUListElement,
     *     modePassword: HTMLInputElement,
     *     modePassphrase: HTMLInputElement,
     *     passwordOptions: HTMLElement,
     *     passphraseOptions: HTMLElement,
     *     lenRange: HTMLInputElement,
     *     lenValue: HTMLOutputElement,
     *     wordRange: HTMLInputElement,
     *     wordValue: HTMLOutputElement,
     *     separatorSelect: HTMLSelectElement,
     *     useUpper: HTMLInputElement,
     *     useLower: HTMLInputElement,
     *     useNumbers: HTMLInputElement,
     *     useSymbols: HTMLInputElement,
     *     noSimilar: HTMLInputElement,
     *     batchSelect: HTMLSelectElement,
     *     generateBtn: HTMLButtonElement,
     *     entropyBadge: HTMLSpanElement,
     *     output: HTMLElement,
     *     revealBtn: HTMLButtonElement,
     *     copyBtn: HTMLButtonElement,
     *     copyHint: HTMLSpanElement,
     *     batchList: HTMLElement,
     *     historyBox: HTMLElement,
     *     historyList: HTMLUListElement,
     *     checkInput: HTMLInputElement,
     *     strengthBar: HTMLElement,
     *     strengthFill: HTMLElement,
     *     strengthLabel: HTMLElement,
     *     strengthBits: HTMLElement,
     *     settingsPanel: HTMLElement,
     *     closeSettingsBtn: HTMLButtonElement,
     *     themeSelect: HTMLSelectElement,
     *     autoClear: HTMLInputElement,
     *     historyToggle: HTMLInputElement
     * }} UiElements
     * @typedef {{
     *     lang: LanguageCode,
     *     theme: ThemeSetting,
     *     settings: RendererSettings,
     *     output: string,
     *     bits: number | null,
     *     outputErrorKey: string | null,
     *     masked: boolean,
     *     batch: BatchEntry[],
     *     history: string[],
     *     checkBits: number | null,
     *     persistTimer: ReturnType<typeof setTimeout> | null,
     *     webClearTimer: ReturnType<typeof setTimeout> | null,
     *     webClipboardText: string | null,
     *     loaded: boolean
     * }} RendererState
     */

    var Core = window.PasswordCore;
    var I18N = window.PasswordI18N;
    var bridge = window.passwordGenerator && typeof window.passwordGenerator.copyText === "function" ? window.passwordGenerator : null;

    var AUTO_CLEAR_MS = Core.AUTO_CLEAR_SECONDS * 1000;
    var HISTORY_LIMIT = 5;
    var WEB_STORAGE_KEY = "twoPasswordSettings";
    // Keep in sync with I18N.LANGUAGES. Validation stays independent from the translation
    // object so persisted preferences never carry UI/translation data into storage.
    /** @type {LanguageCode[]} */
    var SUPPORTED_LANGUAGES = ["ar", "en", "zh", "de", "tr", "fr", "ar-TN", "es", "hi", "eo"];
    /** @type {readonly BatchCount[]} */
    var BATCH_OPTIONS = [1, 5, 10, 20];
    /** @type {readonly ThemeSetting[]} */
    var THEMES = ["system", "light", "dark"];
    /** @type {readonly Separator[]} */
    var SEPARATORS = ["-", " ", ".", "_"];

    /** @type {Readonly<RendererSettings>} */
    var DEFAULT_SETTINGS = Object.freeze({
        language: "ar",
        theme: "system",
        mode: "password",
        length: 16,
        wordCount: 6,
        separator: "-",
        upper: true,
        lower: true,
        numbers: true,
        symbols: true,
        excludeSimilar: false,
        batchCount: 1,
        autoClear: true,
        history: false
    });

    /**
     * @template {HTMLElement} T
     * @param {string} id
     * @returns {T}
     */
    function $(id) {
        return /** @type {T} */ (document.getElementById(id));
    }

    /** @type {UiElements} */
    var ui = {
        settingsBtn: $("settingsBtn"),
        langToggle: $("langToggle"),
        langSwitcher: $("langSwitcher"),
        langMenu: $("langMenu"),
        modePassword: $("modePassword"),
        modePassphrase: $("modePassphrase"),
        passwordOptions: $("passwordOptions"),
        passphraseOptions: $("passphraseOptions"),
        lenRange: $("lenRange"),
        lenValue: $("lenValue"),
        wordRange: $("wordRange"),
        wordValue: $("wordValue"),
        separatorSelect: $("separatorSelect"),
        useUpper: $("useUpper"),
        useLower: $("useLower"),
        useNumbers: $("useNumbers"),
        useSymbols: $("useSymbols"),
        noSimilar: $("noSimilar"),
        batchSelect: $("batchSelect"),
        generateBtn: $("generateBtn"),
        entropyBadge: $("entropyBadge"),
        output: $("output"),
        revealBtn: $("revealBtn"),
        copyBtn: $("copyBtn"),
        copyHint: $("copyHint"),
        batchList: $("batchList"),
        historyBox: $("historyBox"),
        historyList: $("historyList"),
        checkInput: $("checkInput"),
        strengthBar: $("strengthBar"),
        strengthFill: $("strengthFill"),
        strengthLabel: $("strengthLabel"),
        strengthBits: $("strengthBits"),
        settingsPanel: $("settingsPanel"),
        closeSettingsBtn: $("closeSettingsBtn"),
        themeSelect: $("themeSelect"),
        autoClear: $("autoClear"),
        historyToggle: $("historyToggle")
    };

    /** @type {RendererState} */
    var state = {
        lang: "ar",
        theme: "system",
        settings: Object.assign({}, DEFAULT_SETTINGS),
        output: "",
        bits: null,
        outputErrorKey: null,
        masked: false,
        batch: [],
        history: [],
        checkBits: null,
        persistTimer: null,
        webClearTimer: null,
        webClipboardText: null,
        loaded: false
    };

    /* ---------- Localization ---------- */
    /**
     * @param {string} key
     * @param {Record<string, string | number>} [vars]
     * @returns {string}
     */
    function t(key, vars) {
        return I18N.t(state.lang, key, vars);
    }

    /* ---------- Sanitize local settings ---------- */
    /**
     * @param {unknown} lang
     * @returns {LanguageCode}
     */
    function normalizeLanguage(lang) {
        if (lang === "tn" || lang === "aeb") return "ar-TN";
        return SUPPORTED_LANGUAGES.includes(/** @type {LanguageCode} */ (lang))
            ? /** @type {LanguageCode} */ (lang)
            : DEFAULT_SETTINGS.language;
    }

    /**
     * @param {unknown} value
     * @param {number} min
     * @param {number} max
     * @param {number} fallback
     * @returns {number}
     */
    function clampInt(value, min, max, fallback) {
        var parsed = parseInt(/** @type {string} */ (value), 10);
        if (!isFinite(parsed)) parsed = fallback;
        return Math.max(min, Math.min(max, parsed));
    }

    /**
     * @param {unknown} raw
     * @returns {RendererSettings}
     */
    function sanitizeSettings(raw) {
        /** @type {Record<string, unknown>} */
        var src = raw && typeof raw === "object" ? /** @type {Record<string, unknown>} */ (raw) : {};
        /** @type {RendererSettings} */
        var out = Object.assign({}, DEFAULT_SETTINGS);

        var theme = /** @type {ThemeSetting} */ (src.theme);
        var separator = /** @type {Separator} */ (src.separator);
        var batch = /** @type {BatchCount} */ (parseInt(/** @type {string} */ (src.batchCount), 10));

        out.language = normalizeLanguage(src.language);
        out.theme = THEMES.includes(theme) ? theme : "system";
        out.mode = src.mode === "passphrase" ? "passphrase" : "password";
        out.length = clampInt(src.length, Core.LIMITS.minLength, Core.LIMITS.maxLength, DEFAULT_SETTINGS.length);
        out.wordCount = clampInt(src.wordCount, Core.LIMITS.minWords, Core.LIMITS.maxWords, DEFAULT_SETTINGS.wordCount);
        out.separator = SEPARATORS.includes(separator) ? separator : "-";

        /** @type {BooleanSettingKey[]} */
        var booleanKeys = ["upper", "lower", "numbers", "symbols", "excludeSimilar", "autoClear", "history"];
        booleanKeys.forEach(function (key) {
            var value = src[key];
            if (typeof value === "boolean") out[key] = value;
        });

        out.batchCount = BATCH_OPTIONS.includes(batch) ? batch : DEFAULT_SETTINGS.batchCount;
        return out;
    }

    /** @returns {SettingsPatch} */
    function settingsPayload() {
        return {
            language: state.settings.language,
            theme: state.settings.theme,
            mode: state.settings.mode,
            length: state.settings.length,
            wordCount: state.settings.wordCount,
            separator: state.settings.separator,
            upper: state.settings.upper,
            lower: state.settings.lower,
            numbers: state.settings.numbers,
            symbols: state.settings.symbols,
            excludeSimilar: state.settings.excludeSimilar,
            batchCount: state.settings.batchCount,
            autoClear: state.settings.autoClear,
            history: state.settings.history
        };
    }

    /** @returns {Promise<unknown>} */
    async function loadSettings() {
        if (bridge && typeof bridge.loadSettings === "function") {
            try {
                return await bridge.loadSettings();
            } catch (error) {
                return {};
            }
        }
        try {
            var raw = window.localStorage.getItem(WEB_STORAGE_KEY);
            return raw ? JSON.parse(raw) : {};
        } catch (error) {
            return {};
        }
    }

    /** @returns {Promise<void>} */
    async function persistNow() {
        state.persistTimer = null;
        if (!state.loaded) return;
        var payload = settingsPayload();

        if (bridge && typeof bridge.saveSettings === "function") {
            try {
                await bridge.saveSettings(payload);
            } catch (error) {
                // Ignore save errors; the app keeps working.
            }
            return;
        }
        try {
            window.localStorage.setItem(WEB_STORAGE_KEY, JSON.stringify(payload));
        } catch (error) {
            // Ignore local storage errors (for example, private browsing mode).
        }
    }

    /** @returns {void} */
    function schedulePersist() {
        if (state.persistTimer) clearTimeout(state.persistTimer);
        state.persistTimer = setTimeout(persistNow, 150);
    }

    /* ---------- Theme ---------- */
    /**
     * @param {unknown} theme
     * @returns {void}
     */
    function applyTheme(theme) {
        var requested = /** @type {ThemeSetting} */ (theme);
        state.theme = THEMES.includes(requested) ? requested : "system";
        var root = document.documentElement;
        if (state.theme === "system") {
            root.removeAttribute("data-theme");
        } else {
            root.setAttribute("data-theme", state.theme);
        }

        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) {
            var dark =
                state.theme === "dark" ||
                (state.theme === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
            meta.setAttribute("content", dark ? "#0b1220" : "#1e3a5f");
        }
    }

    /* ---------- Language ---------- */
    /** @returns {void} */
    function renderLanguageMenu() {
        if (!ui.langMenu) return;
        ui.langMenu.replaceChildren();

        I18N.LANGUAGES.forEach(function (entry) {
            var selected = entry.code === state.lang;
            var option = document.createElement("li");
            option.className = "lang-option";
            option.id = "langOption-" + entry.code;
            option.setAttribute("role", "option");
            option.setAttribute("data-lang", entry.code);
            option.setAttribute("lang", entry.code);
            option.setAttribute("aria-selected", selected ? "true" : "false");
            option.tabIndex = -1;

            var flag = document.createElement("img");
            flag.className = "lang-flag";
            flag.src = entry.flag;
            flag.alt = "";
            flag.width = 22;
            flag.height = 16;
            flag.draggable = false;
            flag.setAttribute("aria-hidden", "true");

            var name = document.createElement("span");
            name.className = "lang-name";
            name.setAttribute("dir", "auto");
            name.textContent = entry.label;

            var check = document.createElement("span");
            check.className = "lang-check";
            check.setAttribute("aria-hidden", "true");
            check.textContent = selected ? "✓" : "";

            option.append(flag, name, check);
            option.addEventListener("click", function () {
                selectLanguage(entry.code);
            });
            ui.langMenu.appendChild(option);
        });
    }

    /** @returns {void} */
    function openLanguageMenu() {
        if (!ui.langMenu || !ui.langMenu.hidden) return;
        ui.langMenu.hidden = false;
        ui.langToggle.setAttribute("aria-expanded", "true");
        var selected = /** @type {HTMLElement | null} */ (
            ui.langMenu.querySelector('[aria-selected="true"]') || ui.langMenu.firstElementChild
        );
        if (selected) selected.focus();
    }

    /**
     * @param {boolean} returnFocus
     * @returns {void}
     */
    function closeLanguageMenu(returnFocus) {
        if (!ui.langMenu || ui.langMenu.hidden) return;
        ui.langMenu.hidden = true;
        ui.langToggle.setAttribute("aria-expanded", "false");
        if (returnFocus) ui.langToggle.focus();
    }

    /**
     * @param {unknown} code
     * @returns {void}
     */
    function selectLanguage(code) {
        var next = normalizeLanguage(code);
        var changed = state.settings.language !== next;
        state.settings.language = next;
        applyLanguage(next);
        closeLanguageMenu(false);
        ui.langToggle.focus();
        if (changed) schedulePersist();
    }

    /**
     * @param {KeyboardEvent} event
     * @returns {void}
     */
    function onLanguageMenuKeydown(event) {
        var options = /** @type {HTMLElement[]} */ (Array.prototype.slice.call(ui.langMenu.querySelectorAll(".lang-option")));
        var index = options.indexOf(/** @type {HTMLElement} */ (document.activeElement));
        var nextIndex;

        if (event.key === "ArrowDown") nextIndex = index < 0 ? 0 : (index + 1) % options.length;
        else if (event.key === "ArrowUp") nextIndex = index <= 0 ? options.length - 1 : index - 1;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = options.length - 1;
        else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (options[index]) selectLanguage(options[index].getAttribute("data-lang"));
            return;
        } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closeLanguageMenu(true);
            return;
        } else if (event.key === "Tab") {
            closeLanguageMenu(false);
            return;
        } else {
            return;
        }

        event.preventDefault();
        if (nextIndex >= 0 && options[nextIndex]) options[nextIndex].focus();
    }

    /**
     * @param {unknown} lang
     * @returns {void}
     */
    function applyLanguage(lang) {
        state.lang = normalizeLanguage(lang);
        I18N.apply(state.lang, document);
        document.title = t("pageTitle");
        renderLanguageMenu();

        renderOutput();
        renderEntropy();
        renderBatch();
        renderHistory();
        updateCopyHint();
        updateGenerateButtonLabel();
        resetCopyState();
        evaluate(state.checkBits);
    }

    /** @returns {void} */
    function updateGenerateButtonLabel() {
        ui.generateBtn.textContent = t(state.settings.mode === "passphrase" ? "generatePassphraseBtn" : "generateBtn");
    }

    /** @returns {void} */
    function updateCopyHint() {
        if (!state.settings.autoClear) {
            ui.copyHint.textContent = t("copyNoAutoClearNote");
            return;
        }
        ui.copyHint.textContent = t(bridge ? "copyAutoClearNote" : "copyWebAutoClearNote");
    }

    /* ---------- Sync between settings and interface ---------- */
    /** @returns {void} */
    function applyModeUI() {
        var isPassphrase = state.settings.mode === "passphrase";
        ui.modePassword.checked = !isPassphrase;
        ui.modePassphrase.checked = isPassphrase;
        ui.passwordOptions.hidden = isPassphrase;
        ui.passphraseOptions.hidden = !isPassphrase;
        updateGenerateButtonLabel();
    }

    /** @returns {void} */
    function syncUIFromSettings() {
        var s = state.settings;
        ui.lenRange.value = String(s.length);
        ui.lenValue.textContent = String(s.length);
        ui.wordRange.value = String(s.wordCount);
        ui.wordValue.textContent = String(s.wordCount);
        ui.separatorSelect.value = s.separator;
        ui.useUpper.checked = s.upper;
        ui.useLower.checked = s.lower;
        ui.useNumbers.checked = s.numbers;
        ui.useSymbols.checked = s.symbols;
        ui.noSimilar.checked = s.excludeSimilar;
        ui.batchSelect.value = String(s.batchCount);
        ui.themeSelect.value = s.theme;
        ui.autoClear.checked = s.autoClear;
        ui.historyToggle.checked = s.history;
        applyModeUI();
    }

    /* ---------- Generation ---------- */
    /** @returns {GenerateOptions} */
    function generateOptions() {
        var s = state.settings;
        return {
            mode: s.mode,
            length: s.length,
            wordCount: s.wordCount,
            separator: s.separator,
            upper: s.upper,
            lower: s.lower,
            numbers: s.numbers,
            symbols: s.symbols,
            excludeSimilar: s.excludeSimilar
        };
    }

    /**
     * @param {GenerationFailure} result
     * @returns {string}
     */
    function errorKeyFor(result) {
        if (result.error === "NO_CHARSET") return "noCharset";
        if (result.error === "NO_WORDLIST") return "noWordlist";
        return "cryptoError";
    }

    /** @returns {void} */
    function generate() {
        if (!Core) {
            showError("cryptoError");
            return;
        }

        var options = generateOptions();
        var count = state.settings.batchCount;
        /** @type {GenerationSuccess[]} */
        var results = [];

        try {
            for (var i = 0; i < count; i++) {
                var result = Core.generate(options, window.crypto);
                if (result.error) {
                    showError(errorKeyFor(result));
                    return;
                }
                results.push(result);
            }
        } catch (error) {
            showError("cryptoError");
            return;
        }

        state.outputErrorKey = null;
        state.batch = results;
        state.output = results[0].password;
        state.bits = results[0].entropyBits;
        state.masked = false;

        renderOutput();
        renderEntropy();
        renderBatch();

        ui.checkInput.value = state.output;
        state.checkBits = state.bits;
        evaluate(state.checkBits);

        if (state.settings.history) {
            addHistory(state.output);
        }

        resetCopyState();
    }

    /**
     * @param {string} key
     * @returns {void}
     */
    function showError(key) {
        state.outputErrorKey = key;
        state.output = "";
        state.bits = null;
        state.batch = [];
        state.masked = false;
        renderOutput();
        renderEntropy();
        renderBatch();
        resetCopyState();
    }

    /** @returns {void} */
    function renderOutput() {
        var isError = Boolean(state.outputErrorKey);
        ui.output.classList.toggle("is-error", isError);

        if (isError) {
            ui.output.textContent = t(/** @type {string} */ (state.outputErrorKey));
        } else if (!state.output) {
            ui.output.textContent = t("initialOutput");
        } else if (state.masked) {
            ui.output.textContent = new Array(state.output.length + 1).join("•");
        } else {
            ui.output.textContent = state.output;
        }

        var hasOutput = Boolean(state.output) && !isError;
        ui.revealBtn.hidden = !hasOutput;
        ui.revealBtn.disabled = !hasOutput;
        ui.revealBtn.textContent = state.masked ? t("revealShow") : t("revealHide");
        ui.revealBtn.setAttribute("aria-pressed", state.masked ? "true" : "false");
        ui.copyBtn.disabled = !hasOutput;

        // The strength-check field mirrors the generated password, so it must be masked
        // together with the output when the user chooses to hide the password.
        ui.checkInput.type = state.masked ? "password" : "text";
    }

    /** @returns {void} */
    function renderEntropy() {
        if (state.bits === null || state.bits === undefined) {
            ui.entropyBadge.hidden = true;
            ui.entropyBadge.textContent = "";
            return;
        }
        ui.entropyBadge.hidden = false;
        ui.entropyBadge.textContent = t("entropyBadge", { bits: state.bits });
    }

    /**
     * @param {string} text
     * @returns {string}
     */
    function displayValue(text) {
        return state.masked ? new Array(text.length + 1).join("•") : text;
    }

    /**
     * @param {string} text
     * @param {number} index
     * @param {string} [extraClass]
     * @returns {CopyButton}
     */
    function makeCopyButton(text, index, extraClass) {
        var button = document.createElement("button");
        button.type = "button";
        button.className = "secondary small-btn " + (extraClass || "");
        button.textContent = "📋";
        button.setAttribute("aria-label", t("copyBtnAria", { index: index }));
        button.title = t("copyAria");
        button.addEventListener("click", function () {
            copyValue(text, button, true);
        });
        return button;
    }

    /** @returns {void} */
    function renderBatch() {
        ui.batchList.replaceChildren();

        if (state.batch.length <= 1) {
            ui.batchList.hidden = true;
            return;
        }

        ui.batchList.hidden = false;
        state.batch.forEach(function (item, index) {
            var row = document.createElement("div");
            row.className = "batch-item";

            var number = document.createElement("span");
            number.className = "batch-index";
            number.textContent = "#" + (index + 1);

            var value = document.createElement("code");
            value.className = "batch-value";
            value.dir = "ltr";
            value.textContent = displayValue(item.password);

            row.appendChild(number);
            row.appendChild(value);
            row.appendChild(makeCopyButton(item.password, index + 1, "batch-copy"));
            ui.batchList.appendChild(row);
        });
    }

    /* ---------- Temporary in-memory history ---------- */
    /**
     * @param {string} password
     * @returns {void}
     */
    function addHistory(password) {
        state.history = [password]
            .concat(
                state.history.filter(function (item) {
                    return item !== password;
                })
            )
            .slice(0, HISTORY_LIMIT);
        renderHistory();
    }

    /** @returns {void} */
    function renderHistory() {
        ui.historyBox.hidden = !state.settings.history;
        ui.historyList.replaceChildren();

        if (!state.settings.history) return;

        if (state.history.length === 0) {
            var empty = document.createElement("li");
            empty.className = "history-empty";
            empty.textContent = t("historyEmpty");
            ui.historyList.appendChild(empty);
            return;
        }

        state.history.forEach(function (password, index) {
            var row = document.createElement("li");
            row.className = "history-item";

            var value = document.createElement("code");
            value.className = "batch-value";
            value.dir = "ltr";
            value.textContent = displayValue(password);

            row.appendChild(value);
            row.appendChild(makeCopyButton(password, index + 1, "history-copy"));
            ui.historyList.appendChild(row);
        });
    }

    /* ---------- Evaluation ---------- */
    /**
     * @param {number | null | undefined} bitsOverride
     * @returns {void}
     */
    function evaluate(bitsOverride) {
        var pwd = ui.checkInput.value;

        if (!pwd) {
            ui.strengthFill.style.width = "0%";
            ui.strengthFill.removeAttribute("data-level");
            ui.strengthLabel.textContent = "—";
            ui.strengthLabel.removeAttribute("data-level");
            ui.strengthBits.textContent = "";
            ui.strengthBar.setAttribute("aria-valuenow", "0");
            ui.strengthBar.removeAttribute("aria-valuetext");
            return;
        }

        var result = Core.evaluateStrength(pwd, bitsOverride !== null && bitsOverride !== undefined ? { bits: bitsOverride } : undefined);
        if (!result) return;

        var levelKey = "level" + result.levelKey.charAt(0).toUpperCase() + result.levelKey.slice(1);
        ui.strengthFill.style.width = result.score + "%";
        ui.strengthFill.setAttribute("data-level", result.levelKey);
        ui.strengthLabel.setAttribute("data-level", result.levelKey);
        ui.strengthLabel.textContent = t(levelKey) + " (" + result.score + "%)";
        ui.strengthBits.textContent = t("strengthBitsLabel", { bits: result.bits });
        ui.strengthBar.setAttribute("aria-valuenow", String(result.score));
        ui.strengthBar.setAttribute("aria-valuetext", ui.strengthLabel.textContent);
    }

    /* ---------- Copy and auto-clear ---------- */
    /**
     * @param {CopyButton | null | undefined} button
     * @returns {void}
     */
    function clearButtonTimer(button) {
        if (button && button._resetTimer) {
            clearTimeout(button._resetTimer);
            button._resetTimer = null;
        }
    }

    /** @returns {void} */
    function resetCopyState() {
        clearButtonTimer(ui.copyBtn);
        ui.copyBtn.classList.remove("copied", "copy-error", "copy-cleared");
        ui.copyBtn.textContent = t("copyBtn");
        ui.copyBtn.disabled = !state.output || Boolean(state.outputErrorKey);
    }

    /**
     * @param {CopyButton | null | undefined} button
     * @param {"copied" | "cleared" | "error"} stateName
     * @param {boolean} isItem
     * @returns {void}
     */
    function showCopyState(button, stateName, isItem) {
        if (!button) return;
        clearButtonTimer(button);
        button.classList.remove("copied", "copy-error", "copy-cleared");

        if (stateName === "copied") {
            button.classList.add("copied");
            button.textContent = isItem ? "✅" : t("copiedBtn");
        } else if (stateName === "cleared") {
            button.classList.add("copied");
            button.textContent = isItem ? "🧹" : t("copyClearedBtn");
        } else {
            button.classList.add("copy-error");
            button.textContent = isItem ? "⚠️" : t("copyErrorBtn");
        }

        button._resetTimer = setTimeout(function () {
            if (button === ui.copyBtn) {
                resetCopyState();
            } else {
                clearButtonTimer(button);
                button.classList.remove("copied", "copy-error", "copy-cleared");
                button.textContent = "📋";
            }
        }, 2200);
    }

    /**
     * @param {string} text
     * @returns {boolean}
     */
    function fallbackCopy(text) {
        var textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.left = "-9999px";
        document.body.appendChild(textarea);
        textarea.select();

        var succeeded = false;
        try {
            succeeded = Boolean(document.execCommand("copy"));
        } catch (error) {
            // execCommand can throw when the document is not focused or the browser blocks it.
        }

        document.body.removeChild(textarea);
        return succeeded;
    }

    /** @returns {void} */
    function cancelWebClipboardClear() {
        if (state.webClearTimer) {
            clearTimeout(state.webClearTimer);
            state.webClearTimer = null;
        }
        state.webClipboardText = null;
    }

    /** @returns {void} */
    function showWebClipboardUnverified() {
        if (state.settings.autoClear) {
            ui.copyHint.textContent = t("copyClipboardNotClearedNote");
        }
    }

    /**
     * @param {string} expectedText
     * @returns {void}
     */
    function scheduleWebClipboardClear(expectedText) {
        cancelWebClipboardClear();
        if (!state.settings.autoClear || !expectedText) return;

        state.webClipboardText = expectedText;
        state.webClearTimer = setTimeout(async function () {
            state.webClearTimer = null;
            var expected = state.webClipboardText;
            if (!expected) return;

            var canVerify =
                window.ClipboardPolicy &&
                typeof window.ClipboardPolicy.clearIfUnchanged === "function" &&
                window.isSecureContext &&
                document.hasFocus() &&
                navigator.clipboard &&
                typeof navigator.clipboard.readText === "function";

            if (!canVerify) {
                if (state.webClipboardText === expected) {
                    state.webClipboardText = null;
                }
                showWebClipboardUnverified();
                return;
            }

            /** @type {ClipboardClearResult} */
            var result;
            try {
                // The shared policy reads first and writes an empty string only after
                // the clipboard is verified to still contain exactly expectedText.
                result = await window.ClipboardPolicy.clearIfUnchanged(navigator.clipboard, expected);
            } catch (error) {
                result = { status: "unverified" };
            }

            if (state.webClipboardText !== expected) {
                // A newer copy owns the pending clear now.
                return;
            }
            state.webClipboardText = null;

            if (result.status === "cleared") {
                showClipboardCleared();
            } else if (result.status !== "changed") {
                showWebClipboardUnverified();
            }
        }, AUTO_CLEAR_MS);
    }

    /** @returns {void} */
    function showClipboardCleared() {
        if (state.output && !state.outputErrorKey) {
            showCopyState(ui.copyBtn, "cleared", false);
        }
    }

    /**
     * @param {string} text
     * @param {CopyButton | null | undefined} button
     * @param {boolean} isItem
     * @returns {Promise<void>}
     */
    async function copyValue(text, button, isItem) {
        if (!text) return;

        try {
            if (bridge) {
                var copied = await bridge.copyText(text, state.settings.autoClear ? AUTO_CLEAR_MS : 0);
                if (!copied) throw new Error("Clipboard rejected the text");
            } else if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
                scheduleWebClipboardClear(text);
            } else {
                cancelWebClipboardClear();
                if (!fallbackCopy(text)) {
                    throw new Error("Copy command failed");
                }
            }
            updateCopyHint();
            showCopyState(button, "copied", isItem);
        } catch (error) {
            console.error("Copy failed:", error);
            showCopyState(button, "error", isItem);
        }
    }

    /* ---------- Settings panel ---------- */
    /** @returns {void} */
    function openSettings() {
        ui.settingsPanel.hidden = false;
        ui.settingsBtn.setAttribute("aria-expanded", "true");
        ui.themeSelect.focus();
    }

    /** @returns {void} */
    function closeSettings() {
        if (ui.settingsPanel.hidden) return;
        ui.settingsPanel.hidden = true;
        ui.settingsBtn.setAttribute("aria-expanded", "false");
        ui.settingsBtn.focus();
    }

    /** @returns {void} */
    function toggleSettings() {
        if (ui.settingsPanel.hidden) openSettings();
        else closeSettings();
    }

    /* ---------- Event wiring ---------- */
    ui.lenRange.addEventListener("input", function () {
        state.settings.length = parseInt(ui.lenRange.value, 10) || DEFAULT_SETTINGS.length;
        ui.lenValue.textContent = ui.lenRange.value;
        schedulePersist();
    });

    ui.wordRange.addEventListener("input", function () {
        state.settings.wordCount = parseInt(ui.wordRange.value, 10) || DEFAULT_SETTINGS.wordCount;
        ui.wordValue.textContent = ui.wordRange.value;
        schedulePersist();
    });

    ui.separatorSelect.addEventListener("change", function () {
        var separator = /** @type {Separator} */ (ui.separatorSelect.value);
        state.settings.separator = SEPARATORS.includes(separator) ? separator : "-";
        schedulePersist();
    });

    /**
     * @param {HTMLInputElement} input
     * @param {BooleanSettingKey} key
     * @returns {void}
     */
    function bindCheckbox(input, key) {
        input.addEventListener("change", function () {
            state.settings[key] = input.checked;
            schedulePersist();
        });
    }
    bindCheckbox(ui.useUpper, "upper");
    bindCheckbox(ui.useLower, "lower");
    bindCheckbox(ui.useNumbers, "numbers");
    bindCheckbox(ui.useSymbols, "symbols");
    bindCheckbox(ui.noSimilar, "excludeSimilar");
    bindCheckbox(ui.autoClear, "autoClear");
    bindCheckbox(ui.historyToggle, "history");

    ui.autoClear.addEventListener("change", function () {
        if (!state.settings.autoClear) {
            cancelWebClipboardClear();
        }
        updateCopyHint();
    });

    ui.historyToggle.addEventListener("change", function () {
        if (!ui.historyToggle.checked) {
            state.history = [];
        }
        renderHistory();
    });

    ui.batchSelect.addEventListener("change", function () {
        var value = /** @type {BatchCount} */ (parseInt(ui.batchSelect.value, 10));
        state.settings.batchCount = BATCH_OPTIONS.includes(value) ? value : 1;
        if (state.settings.batchCount === 1 && state.batch.length > 1) {
            state.batch = state.output ? [{ password: state.output, entropyBits: state.bits }] : [];
            renderBatch();
        } else if (state.batch.length > state.settings.batchCount) {
            // Never show more results than the newly selected batch size.
            state.batch = state.batch.slice(0, state.settings.batchCount);
            renderBatch();
        }
        schedulePersist();
    });

    function onModeChange() {
        state.settings.mode = ui.modePassphrase.checked ? "passphrase" : "password";
        applyModeUI();
        schedulePersist();
    }
    ui.modePassword.addEventListener("change", onModeChange);
    ui.modePassphrase.addEventListener("change", onModeChange);

    ui.generateBtn.addEventListener("click", generate);
    ui.copyBtn.addEventListener("click", function () {
        copyValue(state.output, ui.copyBtn, false);
    });

    ui.revealBtn.addEventListener("click", function () {
        if (!state.output || state.outputErrorKey) return;
        state.masked = !state.masked;
        renderOutput();
        renderBatch();
        renderHistory();
    });

    ui.checkInput.addEventListener("input", function () {
        state.checkBits = null;
        evaluate(null);
    });

    ui.settingsBtn.addEventListener("click", toggleSettings);
    ui.closeSettingsBtn.addEventListener("click", closeSettings);

    ui.themeSelect.addEventListener("change", function () {
        var theme = /** @type {ThemeSetting} */ (ui.themeSelect.value);
        if (!THEMES.includes(theme)) theme = "system";
        state.settings.theme = theme;
        applyTheme(theme);
        schedulePersist();
    });

    ui.langToggle.addEventListener("click", function () {
        if (ui.langMenu.hidden) {
            openLanguageMenu();
        } else {
            closeLanguageMenu(false);
        }
    });

    ui.langToggle.addEventListener("keydown", function (event) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            openLanguageMenu();
        }
    });

    ui.langMenu.addEventListener("keydown", onLanguageMenuKeydown);

    document.addEventListener("click", function (event) {
        if (ui.langMenu.hidden) return;
        if (ui.langSwitcher && ui.langSwitcher.contains(/** @type {Node | null} */ (event.target))) return;
        closeLanguageMenu(false);
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && ui.langMenu && !ui.langMenu.hidden) {
            closeLanguageMenu(true);
            return;
        }
        if (event.key === "Escape" && !ui.settingsPanel.hidden) {
            closeSettings();
            return;
        }

        var mod = event.ctrlKey || event.metaKey;
        if (!mod || event.altKey) return;

        var key = (event.key || "").toLowerCase();
        var target = /** @type {HTMLElement | null} */ (event.target);
        var isEditable = Boolean(
            target &&
            (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)
        );

        if (key === "c" && !event.shiftKey) {
            var selection = window.getSelection ? String(window.getSelection()) : "";
            if (isEditable || selection.length > 0) return; // Keep default copying for selected text
            if (state.output && !state.outputErrorKey && !event.repeat) {
                event.preventDefault();
                copyValue(state.output, ui.copyBtn, false);
            }
            return;
        }

        // Browser only; in Electron the application menu handles these shortcuts.
        if (!bridge && key === ",") {
            event.preventDefault();
            toggleSettings();
            return;
        }

        if (!bridge && key === "g") {
            event.preventDefault();
            generate();
        }
    });

    if (bridge) {
        if (typeof bridge.onGenerate === "function") {
            bridge.onGenerate(generate);
        }
        if (typeof bridge.onCopy === "function") {
            bridge.onCopy(function () {
                copyValue(state.output, ui.copyBtn, false);
            });
        }
        if (typeof bridge.onSettings === "function") {
            bridge.onSettings(toggleSettings);
        }
        if (typeof bridge.onClipboardCleared === "function") {
            bridge.onClipboardCleared(showClipboardCleared);
        }
    }

    /* ---------- Startup ---------- */
    async function init() {
        var loaded = await loadSettings();
        state.settings = sanitizeSettings(loaded);

        // PWA shortcuts: index.html?mode=passphrase or ?mode=password
        try {
            var params = new URLSearchParams(window.location.search);
            var requestedMode = params.get("mode");
            if (requestedMode === "passphrase" || requestedMode === "password") {
                state.settings.mode = requestedMode;
            }
        } catch (error) {
            // Ignore invalid parameters.
        }

        applyTheme(state.settings.theme);
        syncUIFromSettings();
        applyLanguage(state.settings.language);
        state.loaded = true;

        renderOutput();
        renderEntropy();
        renderBatch();
        renderHistory();
        generate();
    }

    init().catch(function (error) {
        console.error("Initialization failed:", error);
        if (Core) {
            syncUIFromSettings();
            applyLanguage("ar");
            state.loaded = true;
            generate();
        }
    });
})();
