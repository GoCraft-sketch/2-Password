import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { I18nService } = require("../application/i18n-service.js");
const { SettingsRepository, createSettingsRepository } = require("../application/settings-repository.js");
const { ClipboardService } = require("../application/clipboard-service.js");
const { UpdateService } = require("../application/update-service.js");
const { DEFAULT_SETTINGS } = require("../settings-store.js");

function tempDir(prefix: string) {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createMemoryClipboard(initial = "") {
    let value = initial;
    const calls: string[] = [];
    return {
        calls,
        value: () => value,
        setValue(next: string) {
            value = next;
        },
        readText() {
            calls.push("read");
            return value;
        },
        writeText(text: string) {
            calls.push(`write:${text}`);
            value = text;
        },
        clear() {
            calls.push("clear");
            value = "";
        }
    };
}

function createManualTimers() {
    let nextId = 1;
    const scheduled = new Map<number, { callback: () => void; ms: number }>();
    const cleared: number[] = [];
    return {
        scheduled,
        cleared,
        setTimeoutFn(callback: () => void, ms: number) {
            const id = nextId++;
            scheduled.set(id, { callback, ms });
            return id;
        },
        clearTimeoutFn(id: number) {
            cleared.push(id);
            scheduled.delete(id);
        },
        fireAll() {
            for (const [id, entry] of [...scheduled.entries()]) {
                scheduled.delete(id);
                entry.callback();
            }
        }
    };
}

test("I18nService tracks the active language and normalizes aliases", () => {
    const service = new I18nService();
    assert.equal(service.language, "ar");
    assert.equal(service.isRtl(), true);

    assert.equal(service.setLanguage("en"), "en");
    assert.equal(service.language, "en");
    assert.equal(service.isRtl(), false);
    assert.equal(service.t("menuGenerate"), "Generate New Password");
    assert.equal(service.translate("menuGenerate"), service.t("menuGenerate"));

    assert.equal(service.setLanguage("tn"), "ar-TN");
    assert.equal(service.isRtl(), true);
    assert.ok(service.t("updateNotAvailableDetail", { version: "9.9.9" }).includes("9.9.9"));

    assert.equal(service.setLanguage("not-a-language"), "ar");
    assert.equal(new I18nService({ language: "fr" }).language, "fr");
    assert.equal(new I18nService({ language: null }).language, "ar");
});

test("I18nService delegates to an injected translator without touching global state", () => {
    const calls: unknown[][] = [];
    const translator = {
        normalize(lang: string | null | undefined) {
            calls.push(["normalize", lang]);
            return lang === "xx" ? "en" : "en";
        },
        t(lang: string, key: string, vars?: Record<string, string | number>) {
            calls.push(["t", lang, key, vars]);
            return `${lang}:${key}:${vars && vars.version ? vars.version : ""}`;
        },
        isRtl() {
            return false;
        }
    };
    const service = new I18nService({ language: "xx", translator });
    assert.equal(service.language, "en");
    assert.equal(service.t("hello", { version: "1" }), "en:hello:1");
    assert.equal(service.isRtl(), false);
    assert.deepEqual(calls[0], ["normalize", "xx"]);
});

test("SettingsRepository persists validated settings and reloads them through SettingsStore", () => {
    const dir = tempDir("twopassword-repo-");
    try {
        const repo = createSettingsRepository(dir);
        assert.ok(repo instanceof SettingsRepository);
        assert.equal(repo.filePath, path.join(dir, "settings.json"));
        assert.deepEqual(repo.load(), { ...DEFAULT_SETTINGS });

        const updated = repo.set({ language: "en", length: 24, theme: "dark", unknownKey: "ignored" }, { immediate: true });
        assert.equal(updated.language, "en");
        assert.equal(updated.length, 24);
        assert.equal(updated.theme, "dark");
        assert.equal("unknownKey" in updated, false);

        const reloaded = new SettingsRepository(dir);
        assert.equal(reloaded.get().language, "en");
        assert.equal(reloaded.get().length, 24);

        assert.equal(repo.update({ language: "fr" }).language, "fr");
        assert.equal(repo.save({ language: "de" }).language, "de");
        assert.equal(repo.reset().language, DEFAULT_SETTINGS.language);
        repo.flush();

        // Hostile patches are sanitized, never persisted raw.
        const sanitized = repo.set({ language: "<script>", length: 99999 });
        assert.equal(sanitized.language, DEFAULT_SETTINGS.language);
        assert.equal(sanitized.length, 60);
        assert.ok(fs.existsSync(repo.filePath));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("ClipboardService validates input before touching the clipboard", async () => {
    const clipboard = createMemoryClipboard();
    const timers = createManualTimers();
    const service = new ClipboardService({ clipboard, setTimeoutFn: timers.setTimeoutFn, clearTimeoutFn: timers.clearTimeoutFn });

    assert.equal(await service.copyText("", 60000), false);
    assert.equal(await service.copyText(null, 60000), false);
    assert.equal(await service.copyText("x".repeat(10001), 60000), false);
    assert.equal(await service.copyText({ text: "x" }, 60000), false);
    assert.deepEqual(clipboard.calls, []);
    assert.equal(timers.scheduled.size, 0);
    assert.equal(service.hasPendingText(), false);

    assert.equal(await service.copyText("x".repeat(10000), undefined), true);
    assert.equal(clipboard.value(), "x".repeat(10000));
    assert.equal(service.hasPendingText(), false);
    assert.equal(timers.scheduled.size, 0);
});

test("ClipboardService schedules a verified clear only for supported delays", async () => {
    const clipboard = createMemoryClipboard();
    const timers = createManualTimers();
    let notifications = 0;
    const service = new ClipboardService({
        clipboard,
        onCleared: () => notifications++,
        setTimeoutFn: timers.setTimeoutFn,
        clearTimeoutFn: timers.clearTimeoutFn
    });

    for (const invalidDelay of [0, 500, 999, 600001, Number.NaN, "soon"]) {
        assert.equal(await service.copyText("value", invalidDelay), true);
        assert.equal(timers.scheduled.size, 0, `delay ${String(invalidDelay)} must not schedule a clear`);
        assert.equal(service.hasPendingText(), false);
    }

    assert.equal(await service.copyText("secret-token", 60000), true);
    assert.equal(service.hasPendingText(), true);
    assert.equal(timers.scheduled.size, 1);
    const [[, timer]] = [...timers.scheduled.entries()];
    assert.equal(timer.ms, 60000);

    timers.fireAll();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(clipboard.value(), "");
    assert.deepEqual(clipboard.calls.slice(-2), ["read", "clear"]);
    assert.equal(notifications, 1);
    assert.equal(service.hasPendingText(), false);

    // Boundaries are inclusive.
    assert.equal(await service.copyText("boundary-low", 1000), true);
    assert.equal(timers.scheduled.size, 1);
    timers.fireAll();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(clipboard.value(), "");
    assert.equal(await service.copyText("boundary-high", 600000), true);
    assert.equal(timers.scheduled.size, 1);
    timers.fireAll();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(notifications, 3);
});

test("ClipboardService leaves replaced clipboard content untouched and cancels stale timers", async () => {
    const clipboard = createMemoryClipboard();
    const timers = createManualTimers();
    let notifications = 0;
    const service = new ClipboardService({
        clipboard,
        onCleared: () => notifications++,
        setTimeoutFn: timers.setTimeoutFn,
        clearTimeoutFn: timers.clearTimeoutFn
    });

    await service.copyText("first-secret", 5000);
    const firstTimerId = [...timers.scheduled.keys()][0];
    clipboard.setValue("user copied something else");
    timers.fireAll();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(clipboard.value(), "user copied something else");
    assert.equal(notifications, 0);

    await service.copyText("second-secret", 5000);
    const secondTimerId = [...timers.scheduled.keys()][0];
    await service.copyText("third-secret", 5000);
    assert.equal(timers.cleared.includes(firstTimerId), false, "the fired timer has already completed");
    assert.equal(timers.cleared.includes(secondTimerId), true, "replacing the copy cancels the pending timer");
    assert.equal(timers.scheduled.size, 1);
    assert.equal(clipboard.value(), "third-secret");

    service.cancelPendingClear();
    assert.equal(timers.scheduled.size, 0);
    assert.equal(service.hasPendingText(), false);
    assert.equal(clipboard.value(), "third-secret");

    clipboard.setValue("fourth-secret");
    await service.copyText("fourth-secret", 5000);
    service.dispose();
    assert.equal(timers.scheduled.size, 0);
    assert.equal(service.hasPendingText(), false);
});

test("ClipboardService serializes concurrent writes so an older copy cannot cancel the newer clear", async () => {
    const timers = createManualTimers();
    const pending: Array<{ text: string; finish: () => void }> = [];
    let value = "";
    const clipboard = {
        readText() {
            return value;
        },
        writeText(text: string) {
            return new Promise<void>((resolve) => {
                pending.push({
                    text,
                    finish: () => {
                        value = text;
                        resolve();
                    }
                });
            });
        },
        clear() {
            value = "";
        }
    };
    let notifications = 0;
    const service = new ClipboardService({
        clipboard,
        onCleared: () => notifications++,
        setTimeoutFn: timers.setTimeoutFn,
        clearTimeoutFn: timers.clearTimeoutFn
    });

    const first = service.copyText("first-secret", 5000);
    const second = service.copyText("second-secret", 5000);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(pending.length, 1, "the second write must wait for the first");
    assert.equal(pending[0].text, "first-secret");

    pending[0].finish();
    await new Promise((resolve) => setImmediate(resolve));
    const firstTimerId = [...timers.scheduled.keys()][0];
    assert.equal(timers.scheduled.size, 1);
    assert.equal(pending.length, 2);
    assert.equal(pending[1].text, "second-secret");

    pending[1].finish();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(timers.cleared.includes(firstTimerId), true, "the newer copy replaces the older timer");
    assert.equal(timers.scheduled.size, 1);
    assert.equal(value, "second-secret");
    assert.equal(await first, true);
    assert.equal(await second, true);

    timers.fireAll();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(value, "");
    assert.equal(notifications, 1);
    assert.equal(service.hasPendingText(), false);
});

test("ClipboardService reports write failures without scheduling a clear", async () => {
    const errors: string[] = [];
    const clipboard = {
        writeText() {
            throw new Error("denied");
        }
    };
    const timers = createManualTimers();
    const service = new ClipboardService({
        clipboard,
        setTimeoutFn: timers.setTimeoutFn,
        clearTimeoutFn: timers.clearTimeoutFn,
        logger: { error: (...args: unknown[]) => errors.push(args.join(" ")) }
    });
    assert.equal(await service.copyText("secret", 5000), false);
    assert.equal(timers.scheduled.size, 0);
    assert.equal(service.hasPendingText(), false);
    assert.match(errors[0], /Clipboard write failed: denied/);

    const missingClipboard = new ClipboardService({
        clipboard: null,
        logger: { error: (...args: unknown[]) => errors.push(args.join(" ")) }
    });
    assert.equal(await missingClipboard.copyText("secret", 5000), false);
    assert.equal(errors.length, 2);
});

test("ClipboardService coordinates graceful quit with verified clearing", async () => {
    const clipboard = createMemoryClipboard();
    const timers = createManualTimers();
    let notifications = 0;
    const service = new ClipboardService({
        clipboard,
        onCleared: () => notifications++,
        setTimeoutFn: timers.setTimeoutFn,
        clearTimeoutFn: timers.clearTimeoutFn
    });

    assert.equal(service.prepareQuit(), "allow");

    await service.copyText("quit-secret", 5000);
    assert.equal(timers.scheduled.size, 1);
    assert.equal(service.prepareQuit(), "start");
    assert.equal(timers.scheduled.size, 0, "quit check must cancel the pending timer");
    assert.equal(service.prepareQuit(), "wait");
    assert.equal(await service.clearOnQuit(), true);
    assert.equal(clipboard.value(), "");
    assert.equal(notifications, 0, "quit clearing must not notify the renderer");
    assert.equal(service.prepareQuit(), "allow");
    assert.equal(service.quitCheckComplete, true);

    // A replaced clipboard is not cleared on quit, and the check still completes.
    const clipboard2 = createMemoryClipboard();
    const service2 = new ClipboardService({ clipboard: clipboard2 });
    await service2.copyText("quit-secret-2", 5000);
    clipboard2.setValue("replaced");
    assert.equal(service2.prepareQuit(), "start");
    assert.equal(await service2.clearOnQuit(), false);
    assert.equal(clipboard2.value(), "replaced");
    assert.equal(service2.quitCheckComplete, true);
    service2.dispose();
});

type UpdateEventListener = (payload?: unknown) => unknown;

interface FakeUpdater {
    handlers: Map<string, UpdateEventListener>;
    calls: string[];
    onCalls: string[];
    autoDownload: boolean;
    autoInstallOnAppQuit: boolean;
    allowPrerelease: boolean;
    allowDowngrade: boolean;
    on(event: string, handler: UpdateEventListener): void;
    emit(event: string, payload?: unknown): unknown;
    downloadUpdate(): Promise<void>;
    quitAndInstall(): void;
    checkForUpdates(): Promise<void>;
}

interface UpdateRecord {
    info: Array<{ message: string; detail: string; type: string | undefined }>;
    choices: Array<{ message: string; detail: string; buttons: string[]; cancelId: number }>;
    errors: string[];
    nextChoice?: number;
    immediates?: Array<() => void>;
}

function createFakeUpdater(): FakeUpdater {
    const handlers = new Map<string, UpdateEventListener>();
    const calls: string[] = [];
    const onCalls: string[] = [];
    return {
        handlers,
        calls,
        onCalls,
        autoDownload: true,
        autoInstallOnAppQuit: false,
        allowPrerelease: true,
        allowDowngrade: true,
        on(event: string, handler: UpdateEventListener) {
            onCalls.push(event);
            handlers.set(event, handler);
        },
        emit(event: string, payload?: unknown) {
            return handlers.get(event)!(payload);
        },
        downloadUpdate() {
            calls.push("downloadUpdate");
            return Promise.resolve();
        },
        quitAndInstall() {
            calls.push("quitAndInstall");
        },
        checkForUpdates() {
            calls.push("checkForUpdates");
            return Promise.resolve();
        }
    };
}

function createUpdateService(updater: FakeUpdater | null, overrides: Record<string, unknown> = {}) {
    const record: UpdateRecord = { info: [], choices: [], errors: [] };
    const service = new UpdateService({
        supported: true,
        isPackaged: true,
        i18n: { t: (key: string, vars?: Record<string, string | number>) => (vars && vars.version ? `${key}:${vars.version}` : key) },
        appVersion: "1.2.0",
        showInfoDialog: (message: string, detail: string, type: string | undefined) => record.info.push({ message, detail, type }),
        showChoiceDialog: (message: string, detail: string, buttons: string[], cancelId: number) => {
            record.choices.push({ message, detail, buttons, cancelId });
            return Promise.resolve(record.nextChoice === undefined ? 1 : record.nextChoice);
        },
        loadUpdater: () => updater,
        setImmediateFn: (callback: () => void) => (record.immediates ? record.immediates.push(callback) : callback()),
        logger: { error: (...args: unknown[]) => record.errors.push(args.join(" ")) },
        ...overrides
    });
    return { service, record };
}

test("UpdateService.setup configures electron-updater safely and returns false when unavailable", () => {
    const disabled = createUpdateService(createFakeUpdater(), { supported: false });
    assert.equal(disabled.service.setup(), false);
    assert.equal(disabled.service.autoUpdater, null);

    const throwing = createUpdateService(null, {
        loadUpdater: () => {
            throw new Error("module missing");
        }
    });
    assert.equal(throwing.service.setup(), false);
    assert.equal(throwing.service.autoUpdater, null);
    assert.match(throwing.record.errors[0], /module missing/);

    const empty = createUpdateService(null, { loadUpdater: () => null });
    assert.equal(empty.service.setup(), false);
    assert.match(empty.record.errors[0], /did not return an instance/);

    const updater = createFakeUpdater();
    const { service } = createUpdateService(updater);
    assert.equal(service.setup(), true);
    assert.equal(service.autoUpdater, updater);
    assert.equal(updater.autoDownload, false);
    assert.equal(updater.autoInstallOnAppQuit, true);
    assert.equal(updater.allowPrerelease, false);
    assert.equal(updater.allowDowngrade, false);
    assert.deepEqual([...updater.handlers.keys()].sort(), ["error", "update-available", "update-downloaded", "update-not-available"]);
});

test("UpdateService.setup is idempotent and contains async dialog failures", async () => {
    const updater = createFakeUpdater();
    const { service } = createUpdateService(updater);
    assert.equal(service.setup(), true);
    assert.equal(service.setup(), true);
    assert.deepEqual(updater.onCalls.sort(), ["error", "update-available", "update-downloaded", "update-not-available"]);

    const failingUpdater = createFakeUpdater();
    const failing = createUpdateService(failingUpdater, {
        showChoiceDialog: () => Promise.reject(new Error("dialog failed"))
    });
    failing.service.setup();
    await assert.doesNotReject(async () => {
        await failingUpdater.emit("update-available", { version: "2.0.0" });
        await failingUpdater.emit("update-downloaded", { version: "2.0.0" });
    });
    assert.equal(failing.record.errors.length, 2);
    assert.match(failing.record.errors[0], /dialog failed/);

    // Error details are clipped and control characters are flattened before display.
    failingUpdater.emit("error", { message: "line1\nline2\u0000" + "x".repeat(400) });
    const detail: string = failing.record.info.at(-1)!.detail;
    assert.equal(detail.includes("\nline2"), false);
    const rawDetail = detail.slice(detail.indexOf("(") + 1, -1);
    assert.equal(
        [...rawDetail].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f),
        false
    );
    assert.ok(detail.length < 300);
});

test("UpdateService handlers show localized dialogs and only act on explicit choices", async () => {
    const updater = createFakeUpdater();
    const { service, record } = createUpdateService(updater);
    record.immediates = [];
    service.setup();

    updater.emit("update-not-available");
    assert.deepEqual(record.info[0], {
        message: "updateNotAvailableTitle",
        detail: "updateNotAvailableDetail:1.2.0",
        type: undefined
    });

    record.nextChoice = 1;
    await updater.emit("update-available", { version: "2.0.0" });
    assert.equal(record.choices[0].detail, "updateAvailableDetail:2.0.0");
    assert.deepEqual(record.choices[0].buttons, ["updateDownload", "updateLater"]);
    assert.equal(record.choices[0].cancelId, 1);
    assert.deepEqual(updater.calls, []);

    record.nextChoice = 0;
    await updater.emit("update-available", { version: "2.0.0" });
    assert.deepEqual(updater.calls, ["downloadUpdate"]);

    record.nextChoice = 1;
    await updater.emit("update-downloaded", { version: "2.0.0" });
    assert.equal(record.immediates.length, 0);

    record.nextChoice = 0;
    await updater.emit("update-downloaded", { version: "2.0.0" });
    assert.equal(record.immediates.length, 1);
    record.immediates[0]();
    assert.deepEqual(updater.calls, ["downloadUpdate", "quitAndInstall"]);

    updater.emit("error", new Error("network down ".repeat(60)));
    assert.equal(record.info.at(-1)!.message, "updateErrorTitle");
    assert.equal(record.info.at(-1)!.type, "error");
    assert.match(record.info.at(-1)!.detail, /network down/);
    assert.ok(record.info.at(-1)!.detail.length < 300);
});

test("UpdateService.checkForUpdates only queries the updater for packaged supported builds", () => {
    const updater = createFakeUpdater();
    const packaged = createUpdateService(updater);
    packaged.service.setup();
    packaged.service.checkForUpdates();
    assert.deepEqual(updater.calls, ["checkForUpdates"]);

    const dev = createUpdateService(updater, { isPackaged: false });
    dev.service.setup();
    dev.service.checkForUpdates();
    assert.equal(dev.record.info[0].message, "updateUnavailableTitle");
    assert.equal(dev.record.info[0].detail, "updateUnavailableDetail");

    const unsupported = createUpdateService(updater, { supported: false });
    unsupported.service.checkForUpdates();
    assert.equal(unsupported.record.info[0].message, "updateUnavailableTitle");

    // A rejected checkForUpdates must not surface as an unhandled rejection.
    const failing = createFakeUpdater();
    failing.checkForUpdates = () => Promise.reject(new Error("offline"));
    const failingService = createUpdateService(failing);
    failingService.service.setup();
    failingService.service.checkForUpdates();
});
