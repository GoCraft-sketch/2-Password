#!/usr/bin/env node
/**
 * Full integration test for the Electron app (driven over CDP on a local debugging port).
 * Runs the app with a temporary profile (user-data-dir) so it does not touch user settings.
 *
 * Usage: npm run test:e2e
 */
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const electronPath = require("electron");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.CDP_PORT || 9420);
const isWindows = process.platform === "win32";
const profileDir = path.join(os.tmpdir(), `twopassword-e2e-${process.pid}`);

const failures: string[] = [];
function check(name: string, condition: unknown, detail: string = "") {
    if (condition) {
        console.log(`PASS  ${name}`);
    } else {
        failures.push(name);
        console.log(`FAIL  ${name}${detail ? " :: " + detail : ""}`);
    }
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

interface PageTarget {
    type?: string;
    url?: string;
    webSocketDebuggerUrl: string;
}

async function waitForTarget(targetPort = port, timeoutMs = 30000): Promise<PageTarget> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const response = await fetch(`http://127.0.0.1:${targetPort}/json/list`);
            const targets = (await response.json()) as PageTarget[];
            const page = targets.find((target) => target.type === "page" && /src\/index\.html/i.test(target.url || ""));
            if (page) return page;
        } catch {
            // The app is still starting
        }
        await sleep(250);
    }
    throw new Error("Timed out waiting for the Electron page target");
}

interface PendingRequest {
    resolve: (value: unknown) => void;
    reject: (reason?: unknown) => void;
}

interface EvaluateResponse {
    exceptionDetails?: { exception?: { description?: string }; text?: string };
    result: { value: unknown };
}

class CDP {
    ws: WebSocket;
    nextId: number;
    pending: Map<number, PendingRequest>;

    constructor(wsUrl: string) {
        this.ws = new WebSocket(wsUrl);
        this.nextId = 1;
        this.pending = new Map();
        this.ws.addEventListener("message", (event) => {
            const message = JSON.parse(event.data as string);
            if (message.id && this.pending.has(message.id)) {
                const { resolve, reject } = this.pending.get(message.id)!;
                this.pending.delete(message.id);
                if (message.error) reject(new Error(JSON.stringify(message.error)));
                else resolve(message.result);
            }
        });
    }

    async open() {
        await new Promise<void>((resolve, reject) => {
            this.ws.addEventListener("open", () => resolve(), { once: true });
            this.ws.addEventListener("error", () => reject(new Error("CDP WebSocket error")), { once: true });
        });
    }

    send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            const id = this.nextId++;
            this.pending.set(id, { resolve: (value) => resolve(value as T), reject });
            this.ws.send(JSON.stringify({ id, method, params }));
        });
    }

    async evaluate<T = unknown>(expression: string): Promise<T> {
        const result = await this.send<EvaluateResponse>("Runtime.evaluate", {
            expression,
            awaitPromise: true,
            returnByValue: true
        });
        if (result.exceptionDetails) {
            const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
            throw new Error(`Renderer exception: ${detail}`);
        }
        return result.result.value as T;
    }

    close() {
        try {
            this.ws.close();
        } catch {
            /* ignore */
        }
    }
}

function readClipboard(): string | null {
    if (!isWindows) return null;
    try {
        return execFileSync(
            "powershell",
            ["-NoProfile", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Raw"],
            { encoding: "utf8" }
        ).replace(/\r?\n$/, "");
    } catch {
        return "";
    }
}

async function waitForPageReady(cdp: CDP, attempts = 80): Promise<boolean> {
    let ready = false;
    for (let i = 0; i < attempts && !ready; i++) {
        try {
            ready = await cdp.evaluate<boolean>(`Boolean(
                document.readyState === 'complete' &&
                document.getElementById('output') &&
                window.passwordGenerator &&
                typeof window.passwordGenerator.copyText === 'function'
            )`);
        } catch {
            ready = false;
        }
        if (!ready) await sleep(250);
    }
    return ready;
}

function writeClipboard(text: string): void {
    if (!isWindows) return;
    for (let attempt = 0; attempt < 4; attempt++) {
        try {
            execFileSync("powershell", [
                "-NoProfile",
                "-Command",
                `[Console]::OutputEncoding=[Text.Encoding]::UTF8; Set-Clipboard -Value '${text.replace(/'/g, "''")}'`
            ]);
        } catch {
            /* retry */
        }
        if (readClipboard() === text) return;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 80);
    }
}

async function waitForClipboard(expected: string, timeoutMs = 5000): Promise<string | null> {
    const deadline = Date.now() + timeoutMs;
    let current = readClipboard();
    while (current !== expected && Date.now() < deadline) {
        await sleep(150);
        current = readClipboard();
    }
    return current;
}

/**
 * Launches a short-lived Electron instance, copies a token, optionally replaces the
 * clipboard from "another program", then requests a normal window close so
 * before-quit runs. Returns the clipboard contents after the process has exited.
 */
interface QuitScenarioResult {
    label: string;
    token: string;
    replacement: string;
    afterCopy: string | null;
    afterReplacement: string | null;
    finalClip: string | null;
    exited: boolean;
    exitCode: number | null;
    error: string;
}

async function runQuitClipboardScenario(label: string, portOffset: number, replace: boolean): Promise<QuitScenarioResult> {
    const scenarioPort = port + 10 + portOffset;
    const scenarioProfile = path.join(os.tmpdir(), `twopassword-e2e-quit-${process.pid}-${portOffset}`);
    fs.rmSync(scenarioProfile, { recursive: true, force: true });

    const child = spawn(electronPath, [".", "--dev", `--remote-debugging-port=${scenarioPort}`, `--user-data-dir=${scenarioProfile}`], {
        cwd: root,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, ELECTRON_ENABLE_LOGGING: "0" }
    });
    const exited = new Promise<{ code: number | null; signal: string | null }>((resolve) => {
        child.once("exit", (code, signal) => resolve({ code, signal }));
    });

    let cdp: CDP | null = null;
    const result: QuitScenarioResult = {
        label,
        token: "",
        replacement: "",
        afterCopy: "",
        afterReplacement: "",
        finalClip: null,
        exited: false,
        exitCode: null,
        error: ""
    };

    try {
        const target = await waitForTarget(scenarioPort);
        cdp = new CDP(target.webSocketDebuggerUrl);
        await cdp.open();
        if (!(await waitForPageReady(cdp))) {
            throw new Error("Renderer page did not become ready in time");
        }

        writeClipboard("before-quit-start-" + Date.now());
        result.token = `E2E-Quit-${label}-${Date.now()}`;
        // The maximum delay keeps the timer out of the way so only before-quit can clear it.
        await cdp.evaluate(`window.passwordGenerator.copyText(${JSON.stringify(result.token)}, 600000)`);
        await sleep(150);
        result.afterCopy = readClipboard();

        if (replace) {
            result.replacement = `user-replaced-quit-${label}-${Date.now()}`;
            writeClipboard(result.replacement);
            result.afterReplacement = readClipboard();
        }

        const closeOutput = execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${child.pid}).CloseMainWindow()`], {
            encoding: "utf8",
            timeout: 10000
        }).trim();
        if (closeOutput !== "True") {
            throw new Error(`CloseMainWindow returned ${closeOutput}`);
        }

        const exit = await Promise.race([exited, new Promise<null>((resolve) => setTimeout(() => resolve(null), 10000))]);
        result.exited = Boolean(exit);
        result.exitCode = exit ? exit.code : null;
        await sleep(200);
        result.finalClip = readClipboard();
    } catch (error) {
        result.error = (error instanceof Error ? error.message : String(error)) || String(error);
    } finally {
        if (cdp) cdp.close();
        if (child.exitCode === null) {
            try {
                execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
            } catch {
                /* ignore */
            }
        }
        try {
            fs.rmSync(scenarioProfile, { recursive: true, force: true });
        } catch {
            /* ignore */
        }
    }
    return result;
}

async function main() {
    fs.rmSync(profileDir, { recursive: true, force: true });

    const args = [".", "--dev", `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`];
    if (process.env.E2E_NO_SANDBOX === "1") args.push("--no-sandbox");

    const child = spawn(electronPath, args, {
        cwd: root,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, ELECTRON_ENABLE_LOGGING: "0" }
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
    });

    let cdp = null;
    try {
        const target = await waitForTarget();
        cdp = new CDP(target.webSocketDebuggerUrl);
        await cdp.open();
        // Wait until the page has actually loaded before reading the DOM (the first launch can take longer).
        if (!(await waitForPageReady(cdp))) throw new Error("Renderer page did not become ready in time");

        // ---------- 1) Startup and default generation ----------
        const initial = await cdp.evaluate<string>(`JSON.stringify({
            title: document.title,
            lang: document.documentElement.lang,
            dir: document.documentElement.dir,
            output: document.getElementById('output').textContent,
            entropy: document.getElementById('entropyBadge').textContent,
            strength: document.getElementById('strengthLabel').textContent,
            copyHint: document.getElementById('copyHint').textContent,
            hasCore: typeof PasswordCore,
            coreGlobals: [
                typeof window.TWO_PASSWORD_WORDS,
                typeof window.PasswordCoreConstants,
                typeof window.PasswordCoreSecureRandom,
                typeof window.PasswordCoreCharsetPolicy,
                typeof window.PasswordCoreEntropyCalculator,
                typeof window.PasswordCorePasswordGenerator,
                typeof window.PasswordCorePassphraseGenerator,
                typeof window.PasswordCoreStrengthEstimator,
                typeof window.PasswordCore
            ],
            browserCoreMatches: Boolean(
                window.PasswordCore &&
                window.PasswordCore.classes.PasswordGenerator === window.PasswordCorePasswordGenerator.PasswordGenerator &&
                window.PasswordCore.generatePassword({ length: 14, upper: true, lower: true, numbers: true, symbols: false }).password.length === 14
            ),
            hasI18n: typeof PasswordI18n !== 'undefined' || typeof window.PasswordI18N,
            hasBridge: typeof window.passwordGenerator,
            bridgeMethods: Object.keys(window.passwordGenerator || {}).sort(),
            nodeLeak: typeof window.require + '/' + typeof window.process + '/' + typeof window.module
        })`);
        const s = JSON.parse(initial);
        check("loads in Arabic RTL", s.lang === "ar" && s.dir === "rtl" && /2 Password/.test(s.title));
        check(
            "generates a 16-char password on startup",
            typeof s.output === "string" && s.output.length === 16,
            `length=${typeof s.output === "string" ? s.output.length : typeof s.output}`
        );
        check(
            "browser globals publish the shared core modules",
            s.coreGlobals.every((type: unknown) => type === "object") && s.browserCoreMatches === true,
            JSON.stringify({ coreGlobals: s.coreGlobals, browserCoreMatches: s.browserCoreMatches })
        );
        check("shows entropy badge", /104/.test(s.entropy), s.entropy);
        check("shows strength evaluation", /\(/.test(s.strength), s.strength);
        check("shows auto-clear hint", s.copyHint.length > 0, s.copyHint);
        check(
            "exposes context-isolated bridge",
            s.hasBridge === "object" && s.nodeLeak === "undefined/undefined/undefined",
            `${s.hasBridge} / ${s.nodeLeak}`
        );
        check(
            "bridge API is limited",
            JSON.stringify(s.bridgeMethods) ===
                JSON.stringify(["copyText", "loadSettings", "onClipboardCleared", "onCopy", "onGenerate", "onSettings", "saveSettings"]),
            JSON.stringify(s.bridgeMethods)
        );

        // ---------- 2) Mode, language, and theme ----------
        const interaction = await cdp.evaluate<string>(`(async () => {
            const $ = (id) => document.getElementById(id);
            const out = {};

            // Passphrase
            $('modePassphrase').click();
            $('generateBtn').click();
            out.passphrase = $('output').textContent;
            out.passHidden = $('passphraseOptions').hidden;
            out.pwdHidden = $('passwordOptions').hidden;
            out.passEntropy = $('entropyBadge').textContent;

            // Return to password mode with custom settings
            $('modePassword').click();
            $('lenRange').value = '12';
            $('lenRange').dispatchEvent(new Event('input', { bubbles: true }));
            $('noSimilar').click();
            $('batchSelect').value = '5';
            $('batchSelect').dispatchEvent(new Event('change', { bubbles: true }));
            $('generateBtn').click();
            out.rows = [...document.querySelectorAll('#batchList .batch-value')].map((el) => el.textContent);
            out.primary = $('output').textContent;
            out.entropy = $('entropyBadge').textContent;

            // Larger batch, then reduce it again: visible rows must never exceed the selected size
            $('batchSelect').value = '20';
            $('batchSelect').dispatchEvent(new Event('change', { bubbles: true }));
            $('generateBtn').click();
            out.rows20 = [...document.querySelectorAll('#batchList .batch-value')].map((el) => el.textContent);
            $('batchSelect').value = '5';
            $('batchSelect').dispatchEvent(new Event('change', { bubbles: true }));
            out.trimmedRows = [...document.querySelectorAll('#batchList .batch-value')].map((el) => el.textContent);
            out.primaryAfterTrim = $('output').textContent;

            // Hide and reveal (the strength input mirrors the generated password and must mask too)
            out.checkTypeBeforeHide = $('checkInput').type;
            $('revealBtn').click();
            out.masked = $('output').textContent;
            out.maskedBatch = document.querySelector('#batchList .batch-value').textContent;
            out.maskedCheckType = $('checkInput').type;
            out.maskedCheckValue = $('checkInput').value;
            $('revealBtn').click();
            out.unmasked = $('output').textContent;
            out.unmaskedCheckType = $('checkInput').type;

            // Strength evaluation
            $('checkInput').value = 'password';
            $('checkInput').dispatchEvent(new Event('input', { bubbles: true }));
            out.weakLabel = $('strengthLabel').textContent;
            out.weakScore = $('strengthBar').getAttribute('aria-valuenow');
            out.weakLevel = $('strengthFill').getAttribute('data-level');

            // Settings panel: dark theme + history + English
            $('settingsBtn').click();
            out.settingsOpen = !$('settingsPanel').hidden;
            $('themeSelect').value = 'dark';
            $('themeSelect').dispatchEvent(new Event('change', { bubbles: true }));
            $('historyToggle').click();
            $('generateBtn').click();
            out.historyCount = document.querySelectorAll('#historyList .history-item').length;

            // Language menu: the globe button opens a 10-language list with flags and native names
            $('langToggle').click();
            out.menuOpen = !$('langMenu').hidden;
            out.menuExpanded = $('langToggle').getAttribute('aria-expanded');
            out.menuRect = (() => { const r = $('langMenu').getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; })();
            out.viewport = { width: innerWidth, height: innerHeight };
            out.menuCount = document.querySelectorAll('#langMenu .lang-option').length;
            out.menuLabels = [...document.querySelectorAll('#langMenu .lang-name')].map((el) => el.textContent);
            out.menuCodes = [...document.querySelectorAll('#langMenu .lang-option')].map((el) => el.getAttribute('data-lang'));
            const flags = [...document.querySelectorAll('#langMenu .lang-flag')];
            await Promise.all(flags.map((img) => img.complete ? Promise.resolve() : new Promise((res) => {
                img.onload = res;
                img.onerror = res;
            })));
            out.flagCount = flags.length;
            out.flagsOk = flags.length === 10 && flags.every((img) => img.complete && img.naturalWidth > 0);
            document.querySelector('#langMenu [data-lang="en"]').click();
            await new Promise((r) => setTimeout(r, 150));
            out.menuClosed = $('langMenu').hidden;
            out.lang = document.documentElement.lang;
            out.dir = document.documentElement.dir;
            out.title = document.title;
            out.genBtn = $('generateBtn').textContent;
            out.selectedLang = document.querySelector('#langMenu [aria-selected="true"]').getAttribute('data-lang');
            $('checkInput').value = 'password';
            $('checkInput').dispatchEvent(new Event('input', { bubbles: true }));
            out.weakLabelEn = $('strengthLabel').textContent;
            out.theme = document.documentElement.getAttribute('data-theme');
            out.bg = getComputedStyle(document.body).backgroundColor;

            // Ctrl+C in the renderer copies the output
            $('closeSettingsBtn').click();
            $('copyBtn').click();
            await new Promise((r) => setTimeout(r, 250));
            out.copyLabel = $('copyBtn').textContent;
            return JSON.stringify(out);
        })()`);
        const r = JSON.parse(interaction);
        const passphraseParts = r.passphrase.split("-");
        check(
            "passphrase mode generates 6 EFF words",
            passphraseParts.length === 6 && passphraseParts.every((w: string) => /^[a-z-]+$/.test(w)),
            "checked generated passphrase format"
        );
        check("passphrase mode toggles option panels", r.passHidden === false && r.pwdHidden === true);
        check("passphrase entropy is 78 bits", /78/.test(r.passEntropy), r.passEntropy);
        check(
            "batch generation returns 5 results",
            Array.isArray(r.rows) && r.rows.length === 5 && r.rows.every((p: string) => p.length === 12),
            `count=${Array.isArray(r.rows) ? r.rows.length : typeof r.rows}`
        );
        check(
            "exclude similar removes similar characters",
            r.rows.every((p: string) => !/[lI1O0o5S8B2Z6G]/.test(p)),
            "checked generated batch rows"
        );
        check("batch results match primary output", r.rows[0] === r.primary);
        check(
            "masking hides primary and batch",
            r.masked === "••••••••••••" && r.maskedBatch === "••••••••••••",
            `masked=${r.masked === "••••••••••••"}/${r.maskedBatch === "••••••••••••"}`
        );
        check(
            "batch generation returns 20 results",
            Array.isArray(r.rows20) && r.rows20.length === 20,
            `count=${Array.isArray(r.rows20) ? r.rows20.length : typeof r.rows20}`
        );
        check(
            "reducing the batch size trims visible results",
            Array.isArray(r.trimmedRows) &&
                r.trimmedRows.length === 5 &&
                r.trimmedRows[0] === r.primaryAfterTrim &&
                JSON.stringify(r.trimmedRows) === JSON.stringify(r.rows20.slice(0, 5)),
            `count=${Array.isArray(r.trimmedRows) ? r.trimmedRows.length : typeof r.trimmedRows}`
        );
        check(
            "masking also masks the strength input",
            r.checkTypeBeforeHide === "text" && r.maskedCheckType === "password" && r.maskedCheckValue === r.primaryAfterTrim,
            `${r.checkTypeBeforeHide}/${r.maskedCheckType}`
        );
        check(
            "unmasking restores output and strength input type",
            r.unmasked === r.primaryAfterTrim && r.unmaskedCheckType === "text",
            `${r.unmasked === r.primaryAfterTrim}/${r.unmaskedCheckType}`
        );
        check("weak password is rated very weak", r.weakScore === "0" && r.weakLevel === "veryWeak", `${r.weakScore}/${r.weakLevel}`);
        check("settings panel opens", r.settingsOpen === true);
        check("history tracks generated passwords", r.historyCount === 1, String(r.historyCount));
        check("globe button opens the language list", r.menuOpen === true && r.menuExpanded === "true", `${r.menuOpen}/${r.menuExpanded}`);
        check(
            "language list is fully visible inside the window in RTL",
            r.menuRect.left >= 0 && r.menuRect.top >= 0 && r.menuRect.right <= r.viewport.width && r.menuRect.bottom <= r.viewport.height,
            `${JSON.stringify(r.menuRect)} in ${JSON.stringify(r.viewport)}`
        );
        check(
            "language list has 10 entries with flags loaded",
            r.menuCount === 10 && r.flagCount === 10 && r.flagsOk === true,
            `${r.menuCount}/${r.flagCount}/${r.flagsOk}`
        );
        check(
            "language list shows native names in order",
            JSON.stringify(r.menuLabels) ===
                JSON.stringify(["عربي", "English", "中文", "Deutsch", "Türkçe", "Français", "تونسي", "Español", "हिन्दी", "Esperanto"]),
            JSON.stringify(r.menuLabels)
        );
        check(
            "language list uses the expected locale codes",
            JSON.stringify(r.menuCodes) === JSON.stringify(["ar", "en", "zh", "de", "tr", "fr", "ar-TN", "es", "hi", "eo"]),
            JSON.stringify(r.menuCodes)
        );
        check(
            "choosing English closes the menu and switches to LTR",
            r.menuClosed === true && r.lang === "en" && r.dir === "ltr" && /Password Generator/.test(r.title) && r.selectedLang === "en",
            `${r.menuClosed}/${r.lang}/${r.dir}/${r.selectedLang}`
        );
        check("UI strings are translated", /Generate/.test(r.genBtn) && /Very weak/.test(r.weakLabelEn), `${r.genBtn} / ${r.weakLabelEn}`);
        check("dark theme is applied", r.theme === "dark" && r.bg === "rgb(11, 18, 32)", `${r.theme}/${r.bg}`);
        check("copy button confirms copy", /Copied/.test(r.copyLabel), r.copyLabel);

        // ---------- 2b) All ten languages ----------
        const languages = JSON.parse(
            await cdp.evaluate<string>(`(async () => {
            const $ = (id) => document.getElementById(id);
            const results = {};
            const codes = [...document.querySelectorAll('#langMenu .lang-option')].map((o) => o.getAttribute('data-lang'));
            for (const code of codes) {
                $('langToggle').click();
                const opt = document.querySelector('#langMenu [data-lang="' + code + '"]');
                if (!opt) { results[code] = { missing: true }; continue; }
                opt.click();
                await new Promise((r) => setTimeout(r, 40));
                results[code] = {
                    htmlLang: document.documentElement.lang,
                    htmlDir: document.documentElement.dir,
                    title: document.title,
                    genBtn: $('generateBtn').textContent,
                    selected: document.querySelector('#langMenu [aria-selected="true"]').getAttribute('data-lang'),
                    expanded: $('langToggle').getAttribute('aria-expanded'),
                    menuHidden: $('langMenu').hidden
                };
            }
            $('langToggle').click();
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            results._escapeClosed = $('langMenu').hidden;
            results._escapeExpanded = $('langToggle').getAttribute('aria-expanded');
            // Return to English for subsequent persistence tests
            $('langToggle').click();
            document.querySelector('#langMenu [data-lang="en"]').click();
            await new Promise((r) => setTimeout(r, 60));
            results._finalLang = document.documentElement.lang;
            results._finalDir = document.documentElement.dir;
            results._finalTitle = document.title;
            return JSON.stringify(results);
        })()`)
        );
        const expectedLangs = {
            ar: { dir: "rtl", title: /مولّد ومقيّم كلمات المرور/ },
            en: { dir: "ltr", title: /Password Generator/ },
            zh: { dir: "ltr", title: /密码生成器/ },
            de: { dir: "ltr", title: /Passwort-Generator/ },
            tr: { dir: "ltr", title: /Parola Oluşturucu/ },
            fr: { dir: "ltr", title: /Générateur de mots de passe/ },
            "ar-TN": { dir: "rtl", title: /مولّد ومقيّم كلمات السر/ },
            es: { dir: "ltr", title: /Generador de contraseñas/ },
            hi: { dir: "ltr", title: /पासवर्ड जनरेटर/ },
            eo: { dir: "ltr", title: /Pasvort-generilo/ }
        };
        for (const [code, expected] of Object.entries(expectedLangs)) {
            const info = languages[code] || {};
            check(
                `language ${code} applies its script, direction and title`,
                info.htmlLang === code &&
                    info.htmlDir === expected.dir &&
                    expected.title.test(info.title || "") &&
                    info.selected === code &&
                    info.expanded === "false" &&
                    info.menuHidden === true &&
                    Boolean(info.genBtn),
                JSON.stringify(info)
            );
        }
        check("Escape closes the language menu", languages._escapeClosed === true && languages._escapeExpanded === "false");
        check(
            "English is restored after the language tour",
            languages._finalLang === "en" && languages._finalDir === "ltr",
            `${languages._finalLang}/${languages._finalDir}/${languages._finalTitle}`
        );

        // ---------- 2c) Keyboard navigation inside the language menu ----------
        const langKeyboard = JSON.parse(
            await cdp.evaluate<string>(`(async () => {
            const toggle = document.getElementById('langToggle');
            const menu = document.getElementById('langMenu');
            const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
            const activeLang = () => document.activeElement && document.activeElement.getAttribute('data-lang');
            toggle.focus();
            key(toggle, 'ArrowDown');
            const opened = !menu.hidden;
            const onOpen = activeLang();
            key(document.activeElement, 'ArrowDown');
            const next = activeLang();
            key(document.activeElement, 'End');
            const last = activeLang();
            key(document.activeElement, 'Home');
            const first = activeLang();
            key(document.activeElement, 'Escape');
            const closedByEsc = menu.hidden && document.activeElement === toggle && toggle.getAttribute('aria-expanded') === 'false';
            toggle.click();
            key(document.activeElement, 'ArrowDown');
            const moved = activeLang();
            key(document.activeElement, 'Enter');
            await new Promise((r) => setTimeout(r, 50));
            const chosen = document.documentElement.lang;
            const closedByEnter = menu.hidden && document.activeElement === toggle;
            // Return to English
            toggle.click();
            document.querySelector('#langMenu [data-lang="en"]').click();
            await new Promise((r) => setTimeout(r, 60));
            return JSON.stringify({ opened, onOpen, next, last, first, closedByEsc, moved, chosen, closedByEnter, finalLang: document.documentElement.lang });
        })()`)
        );
        check(
            "keyboard: ArrowDown opens the list and focuses the current language",
            langKeyboard.opened === true && langKeyboard.onOpen === "en",
            JSON.stringify(langKeyboard)
        );
        check(
            "keyboard: arrows/Home/End move focus and Escape closes",
            langKeyboard.next === "zh" && langKeyboard.last === "eo" && langKeyboard.first === "ar" && langKeyboard.closedByEsc === true,
            JSON.stringify(langKeyboard)
        );
        check(
            "keyboard: Enter selects the focused language",
            langKeyboard.moved === "zh" &&
                langKeyboard.chosen === "zh" &&
                langKeyboard.closedByEnter === true &&
                langKeyboard.finalLang === "en",
            JSON.stringify(langKeyboard)
        );

        // ---------- 2d) The window has a fixed size and cannot be resized programmatically ----------
        const fixedWindow = JSON.parse(
            await cdp.evaluate<string>(`(async () => {
            const before = { w: outerWidth, h: outerHeight, iw: innerWidth, ih: innerHeight };
            window.resizeTo(Math.min(1400, screen.availWidth), Math.min(1000, screen.availHeight));
            await new Promise((r) => setTimeout(r, 700));
            const after = { w: outerWidth, h: outerHeight, iw: innerWidth, ih: innerHeight };
            return JSON.stringify({ before, after, availW: screen.availWidth, availH: screen.availHeight });
        })()`)
        );
        check(
            "window stays fixed at 760x600 even after window.resizeTo",
            fixedWindow.before.w <= 760 &&
                fixedWindow.after.w === fixedWindow.before.w &&
                fixedWindow.after.w === 760 &&
                Math.abs(fixedWindow.before.h - 600) <= 2 &&
                Math.abs(fixedWindow.after.h - 600) <= 2 &&
                fixedWindow.after.iw === fixedWindow.before.iw &&
                fixedWindow.after.iw <= 760,
            JSON.stringify(fixedWindow)
        );

        // ---------- 3) Settings and window persistence ----------
        await sleep(700);
        const settingsPath = path.join(profileDir, "settings.json");
        check("settings file is written to userData", fs.existsSync(settingsPath));
        if (fs.existsSync(settingsPath)) {
            const saved = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
            check(
                "settings persist language/theme/batch/length",
                saved.language === "en" &&
                    saved.theme === "dark" &&
                    saved.batchCount === 5 &&
                    saved.length === 12 &&
                    saved.excludeSimilar === true &&
                    saved.history === true,
                JSON.stringify(saved)
            );
            check(
                "window bounds are persisted",
                saved.windowBounds && saved.windowBounds.width >= 480 && saved.windowBounds.height >= 520,
                JSON.stringify(saved.windowBounds)
            );
        }

        // ---------- 4) Clipboard copy and auto-clear ----------
        if (isWindows) {
            // Note: starting PowerShell and calling Get-Clipboard can take about a second,
            // so use an auto-clear delay much longer than 150 ms so the timer cannot beat the test read.
            writeClipboard("before-copy");
            const copiedToken = "E2E-Clipboard-Token-" + Date.now();
            await cdp.evaluate(`window.passwordGenerator.copyText(${JSON.stringify(copiedToken)}, 5000)`);
            await sleep(150);
            const afterCopy = readClipboard();
            check("desktop copy writes to system clipboard", afterCopy === copiedToken, afterCopy === copiedToken ? "match" : "mismatch");
            await sleep(5100);
            const afterClear = await waitForClipboard("", 5000);
            check("auto-clear empties clipboard after timeout", afterClear === "", afterClear === "" ? "empty" : "not empty");

            await cdp.evaluate(`window.passwordGenerator.copyText('token-2', 2500)`);
            await sleep(200);
            const replacement = "user-replaced-" + Date.now();
            writeClipboard(replacement);
            const afterReplacement = readClipboard();
            await sleep(3600);
            const finalClip = readClipboard();
            // If an external program changes the clipboard while waiting, that is not the app;
            // what matters is that the app did not clear the replacement content (it must not become empty or 'token-2').
            const untouched = finalClip === replacement;
            const externallyChanged = !untouched && finalClip !== "" && finalClip !== "token-2";
            if (externallyChanged) console.log("NOTE  clipboard was changed by another program during the wait");
            check(
                "auto-clear does not wipe user-replaced clipboard",
                afterReplacement === replacement && (untouched || externallyChanged),
                `replacementWritten=${afterReplacement === replacement} untouched=${untouched} externallyChanged=${externallyChanged}`
            );
        } else {
            console.log("SKIP  system clipboard assertions (non-Windows host)");
        }

        // ---------- 5) Renderer keyboard shortcuts ----------
        const shortcut = await cdp.evaluate<string>(`(async () => {
            const btn = document.getElementById('copyBtn');
            btn.textContent = 'ready';
            btn.classList.remove('copied', 'copy-error', 'copy-cleared');
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
            await new Promise((r) => setTimeout(r, 250));
            const afterCopy = btn.textContent;
            const copiedExpected = window.PasswordI18N.t(document.documentElement.lang, 'copiedBtn');
            const hasCopiedClass = btn.classList.contains('copied');
            // Escape closes settings
            document.getElementById('settingsBtn').click();
            const opened = !document.getElementById('settingsPanel').hidden;
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            const closed = document.getElementById('settingsPanel').hidden;
            return JSON.stringify({ afterCopy, copiedExpected, hasCopiedClass, opened, closed });
        })()`);
        const sc = JSON.parse(shortcut);
        check(
            "Ctrl/Cmd+C copies the password when nothing is selected",
            sc.hasCopiedClass === true && sc.afterCopy === sc.copiedExpected && sc.afterCopy !== "ready",
            JSON.stringify(sc)
        );
        check("Escape closes the settings panel", sc.opened === true && sc.closed === true);
    } finally {
        if (cdp) cdp.close();
        try {
            if (isWindows) {
                execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
            } else {
                child.kill("SIGTERM");
            }
        } catch {
            /* ignore */
        }
        await sleep(600);
        try {
            if (!isWindows) child.kill("SIGKILL");
        } catch {
            /* ignore */
        }
        try {
            fs.rmSync(profileDir, { recursive: true, force: true });
        } catch {
            /* ignore */
        }
    }

    // ---------- 6) Graceful quit clipboard verification ----------
    if (isWindows) {
        const replaced = await runQuitClipboardScenario("replaced", 0, true);
        check(
            "graceful quit exits when a replaced clipboard is pending",
            replaced.exited && replaced.exitCode === 0 && replaced.afterCopy === replaced.token,
            JSON.stringify({ ...replaced, token: replaced.token ? "<token>" : "" })
        );
        check(
            "before-quit preserves clipboard content replaced by another app",
            replaced.afterReplacement === replaced.replacement &&
                replaced.finalClip === replaced.replacement &&
                replaced.finalClip !== "" &&
                replaced.finalClip !== replaced.token,
            JSON.stringify({
                exited: replaced.exited,
                error: replaced.error,
                hasReplacement: Boolean(replaced.replacement),
                unchanged: replaced.finalClip === replaced.replacement
            })
        );

        const unchanged = await runQuitClipboardScenario("unchanged", 1, false);
        check(
            "graceful quit exits when an unchanged clipboard is pending",
            unchanged.exited && unchanged.exitCode === 0 && unchanged.afterCopy === unchanged.token,
            JSON.stringify({ ...unchanged, token: unchanged.token ? "<token>" : "" })
        );
        check(
            "before-quit clears the clipboard when it still holds the copied item",
            unchanged.finalClip === "",
            JSON.stringify({ exited: unchanged.exited, error: unchanged.error, cleared: unchanged.finalClip === "" })
        );
    } else {
        console.log("SKIP  graceful-quit clipboard assertions (non-Windows host)");
    }

    if (failures.length > 0) {
        console.error(`\n${failures.length} check(s) failed.`);
        if (stderr.trim()) console.error(stderr.slice(-1500));
        process.exit(1);
    }
    console.log("\nAll desktop e2e checks passed.");
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
