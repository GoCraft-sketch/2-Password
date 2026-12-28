import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { WindowManager } = require("../electron/window-manager.js");
const { MenuBuilder } = require("../electron/menu-builder.js");
const { IpcController } = require("../electron/ipc-controller.js");

class FakeWebContents {
    [key: string]: any;
    constructor() {
        this.listeners = new Map();
    }
    on(event: any, handler: any) {
        this.listeners.set(event, handler);
        return this;
    }
    emit(event: any, ...args: any[]) {
        const handler = this.listeners.get(event);
        if (handler) handler(...args);
        return this;
    }
}

class FakeBrowserWindow {
    [key: string]: any;
    static instances: any[] = [];
    constructor(options: any) {
        this.options = options;
        this.webContents = new FakeWebContents();
        this.listeners = new Map();
        this.destroyed = false;
        this.resizable = options.resizable;
        this.size = [options.width, options.height];
        this.normalBounds = { x: 100, y: 80, width: options.width, height: options.height };
        this.maximized = false;
        this.minimized = false;
        this.fullScreen = false;
        this.shown = false;
        this.focused = false;
        this.loadedFile = null;
        this.backgrounds = [];
        this.resizableCalls = [];
        FakeBrowserWindow.instances.push(this);
    }
    static reset() {
        FakeBrowserWindow.instances = [];
    }
    on(event: any, handler: any) {
        const handlers = this.listeners.get(event) || [];
        handlers.push(handler);
        this.listeners.set(event, handlers);
        return this;
    }
    once(event: any, handler: any) {
        return this.on(event, handler);
    }
    emit(event: any, ...args: any[]) {
        for (const handler of [...(this.listeners.get(event) || [])]) {
            handler(...args);
        }
        return this;
    }
    loadFile(file: any) {
        this.loadedFile = file;
    }
    show() {
        this.shown = true;
    }
    focus() {
        this.focused = true;
    }
    restore() {
        this.minimized = false;
    }
    isDestroyed() {
        return this.destroyed;
    }
    isResizable() {
        return this.resizable;
    }
    setResizable(value: any) {
        this.resizableCalls.push(value);
        this.resizable = value;
        return this;
    }
    setSize(width: any, height: any) {
        this.size = [width, height];
        this.normalBounds.width = width;
        this.normalBounds.height = height;
        return this;
    }
    getSize() {
        return this.size;
    }
    isMinimized() {
        return this.minimized;
    }
    isFullScreen() {
        return this.fullScreen;
    }
    isMaximized() {
        return this.maximized;
    }
    getNormalBounds() {
        return { ...this.normalBounds };
    }
    setBackgroundColor(color: any) {
        this.backgrounds.push(color);
    }
    unmaximize() {
        this.maximized = false;
    }
    close() {
        this.emit("close");
    }
}
FakeBrowserWindow.instances = [];

function createWindowManager(overrides = {}) {
    FakeBrowserWindow.reset();
    const saved: any[] = [];
    const timers: any[] = [];
    const cleared: any[] = [];
    let nextId = 1;
    const manager = new WindowManager({
        BrowserWindow: FakeBrowserWindow,
        screen: { getPrimaryDisplay: () => ({ workArea: { width: 1920, height: 1080 } }) },
        nativeTheme: { shouldUseDarkColors: true },
        appTitle: "2 Password",
        iconPath: "C:/app/icon.ico",
        preloadPath: "C:/app/preload.js",
        indexHtmlPath: "C:/app/index.html",
        isDev: false,
        saveBounds: (bounds: any, immediate: any) => saved.push({ bounds, immediate }),
        setTimeoutFn: (callback: any, ms: any) => {
            const timer = { id: nextId++, callback, ms, cleared: false };
            timers.push(timer);
            return timer.id;
        },
        clearTimeoutFn: (id: any) => {
            cleared.push(id);
            const timer = timers.find((item) => item.id === id);
            if (timer) timer.cleared = true;
        },
        ...overrides
    });
    return { manager, saved, timers, cleared };
}

test("WindowManager builds the fixed-size window with hardened webPreferences", () => {
    const { manager } = createWindowManager();
    assert.equal(manager.window, null);
    const window = manager.createMainWindow();
    assert.equal(manager.window, window);
    assert.equal(FakeBrowserWindow.instances.length, 1);

    const options = window.options;
    assert.equal(options.width, 760);
    assert.equal(options.height, 600);
    assert.equal(options.resizable, false);
    assert.equal(options.maximizable, false);
    assert.equal(options.fullscreenable, false);
    assert.equal(options.backgroundColor, "#0b1220");
    assert.equal(options.webPreferences.preload, "C:/app/preload.js");
    for (const [key, expected] of Object.entries({
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        nodeIntegrationInSubFrames: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        navigateOnDragDrop: false,
        safeDialogs: true,
        enableWebSQL: false,
        spellcheck: false,
        devTools: false
    })) {
        assert.equal(options.webPreferences[key], expected, `webPreferences.${key}`);
    }
    assert.equal(window.loadedFile, "C:/app/index.html");

    // Dev mode enables DevTools only; all other hardening stays on.
    const dev = createWindowManager({ isDev: true });
    const devWindow = dev.manager.createMainWindow();
    assert.equal(devWindow.options.webPreferences.devTools, true);
    assert.equal(devWindow.options.webPreferences.sandbox, true);

    // Small displays clamp the fixed size to the work area.
    const small = createWindowManager({ screen: { getPrimaryDisplay: () => ({ workArea: { width: 640, height: 480 } }) } });
    const smallWindow = small.manager.createMainWindow();
    assert.equal(smallWindow.options.width, 640);
    assert.equal(smallWindow.options.height, 480);

    const light = createWindowManager({ nativeTheme: { shouldUseDarkColors: false } });
    assert.equal(light.manager.createMainWindow().options.backgroundColor, "#e8eaed");
});

test("WindowManager enforces the fixed size on resize, maximize, and ready-to-show", () => {
    const { manager, timers } = createWindowManager();
    const events: any[] = [];
    const window = manager.createMainWindow();

    window.emit("will-resize", { preventDefault: () => events.push("prevented") });
    assert.deepEqual(events, ["prevented"]);

    // Programmatic resize is reverted while restoring the resizable flag.
    window.size = [1000, 800];
    window.resizable = false;
    window.emit("resize");
    assert.deepEqual(window.getSize(), [760, 600]);
    assert.deepEqual(window.resizableCalls, [true, false]);
    assert.equal(window.resizable, false);

    // Maximize is undone and the fixed size re-applied.
    window.maximized = true;
    window.emit("maximize");
    assert.equal(window.isMaximized(), false);
    assert.deepEqual(window.getSize(), [760, 600]);

    // ready-to-show shows the window, normalizes the size immediately and after 120 ms.
    window.size = [800, 640];
    window.emit("ready-to-show");
    assert.equal(window.shown, true);
    assert.deepEqual(window.getSize(), [760, 600]);
    const readyTimer = timers.find((timer) => timer.ms === 120);
    assert.ok(readyTimer, "ready-to-show must schedule the delayed size normalization");
    window.size = [810, 650];
    readyTimer.callback();
    assert.deepEqual(window.getSize(), [760, 600]);

    // Destroyed windows are ignored.
    window.destroyed = true;
    window.emit("resize");
    window.emit("maximize");
    window.emit("ready-to-show");
    assert.equal(window.shown, true);
});

test("WindowManager persists debounced bounds and flushes on close", () => {
    const { manager, saved, timers } = createWindowManager();
    const window = manager.createMainWindow();

    window.emit("move");
    assert.equal(saved.length, 0);
    assert.equal(timers.filter((timer) => timer.ms === 350 && !timer.cleared).length, 1);
    const first = timers.find((timer) => timer.ms === 350);
    window.emit("move");
    assert.equal(first.cleared, true, "a newer move must cancel the pending save");

    const second = timers.filter((timer) => timer.ms === 350 && !timer.cleared).at(-1);
    window.maximized = true;
    second.callback();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].immediate, false);
    assert.deepEqual(saved[0].bounds, { x: 100, y: 80, width: 760, height: 600, maximized: true });

    // Theme refresh after load.
    window.webContents.emit("did-finish-load");
    assert.equal(window.backgrounds.at(-1), "#0b1220");

    // Close flushes immediately; closed clears the reference and notifies the callback.
    const closed = [];
    const { manager: manager2, saved: saved2 } = createWindowManager({ onWindowClosed: (win: any) => closed.push(win) });
    const window2 = manager2.createMainWindow();
    window2.emit("resize");
    const pending = saved2.length;
    window2.emit("close");
    assert.equal(saved2.length, pending + 1);
    assert.equal(saved2.at(-1).immediate, true);
    window2.emit("closed");
    assert.equal(manager2.window, null);
    assert.equal(closed.length, 1);
});

test("WindowManager reuses a live main window and logs loadFile rejections", async () => {
    const { manager } = createWindowManager();
    const first = manager.createMainWindow();
    const second = manager.createMainWindow();
    assert.equal(second, first, "a second create call must return the live window");
    assert.equal(FakeBrowserWindow.instances.length, 1);

    // A destroyed window no longer blocks creating a fresh one.
    first.destroyed = true;
    const third = manager.createMainWindow();
    assert.notEqual(third, first);
    assert.equal(FakeBrowserWindow.instances.length, 2);

    const errors: string[] = [];
    class RejectingWindow extends FakeBrowserWindow {
        loadFile() {
            return Promise.reject(new Error("missing index.html"));
        }
    }
    const { manager: rejectingManager } = createWindowManager({
        BrowserWindow: RejectingWindow,
        logger: { error: (...args: any[]) => errors.push(args.join(" ")) }
    });
    rejectingManager.createMainWindow();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /missing index\.html/);
});

test("WindowManager ignores invalid bounds and exposes showMainWindow/dispose", () => {
    const { manager, saved, timers } = createWindowManager();
    assert.equal(manager.showMainWindow(), false);
    const window = manager.createMainWindow();

    window.normalBounds = { x: 0, y: 0, width: 100, height: 100 };
    window.emit("close");
    assert.equal(saved.length, 0, "invalid window bounds must not be persisted");

    window.minimized = true;
    assert.equal(manager.showMainWindow(), true);
    assert.equal(window.isMinimized(), false);
    assert.equal(window.shown, true);
    assert.equal(window.focused, true);

    window.emit("move");
    const pending = timers.filter((timer) => timer.ms === 350 && !timer.cleared);
    assert.equal(pending.length, 1);
    manager.dispose();
    assert.equal(pending[0].cleared, true);

    window.destroyed = true;
    assert.equal(manager.showMainWindow(), false);
});

function createMenuBuilder(overrides: any = {}) {
    const record: any = { templates: [], installed: [], callbacks: [] };
    const Menu = {
        buildFromTemplate(template: any) {
            record.templates.push(template);
            return { template };
        },
        setApplicationMenu(menu: any) {
            record.installed.push(menu);
        }
    };
    const callbacks = {
        onAbout: () => record.callbacks.push("about"),
        onCheckUpdates: () => record.callbacks.push("checkUpdates"),
        onGenerate: () => record.callbacks.push("generate"),
        onCopyPassword: () => record.callbacks.push("copyPassword"),
        onSettings: () => record.callbacks.push("settings"),
        onCopySelection: () => record.callbacks.push("copySelection")
    };
    const builder = new MenuBuilder({
        Menu,
        i18n: { t: (key: any) => `t:${key}` },
        appTitle: "2 Password",
        isMac: false,
        isDev: false,
        updatesSupported: true,
        isPackaged: true,
        ...callbacks,
        ...overrides
    });
    return { builder, record };
}

function findItem(template: any, label: any) {
    const stack = [...template];
    while (stack.length) {
        const item = stack.shift();
        if (item.label === label) return item;
        if (Array.isArray(item.submenu)) stack.push(...item.submenu);
    }
    return null;
}

test("MenuBuilder builds the localized non-macOS menu and routes commands to callbacks", () => {
    const { builder, record } = createMenuBuilder();
    const template = builder.buildTemplate();
    assert.deepEqual(
        template.map((menu: any) => menu.label),
        ["t:menuFile", "t:menuEdit", "t:menuView", "t:menuWindow", "t:menuHelp"]
    );

    const file = template[0];
    assert.equal(findItem(file.submenu, "t:menuGenerate").accelerator, "CmdOrCtrl+G");
    assert.equal(findItem(file.submenu, "t:menuCopyPassword").accelerator, "CmdOrCtrl+Shift+C");
    assert.equal(findItem(file.submenu, "t:menuSettings").accelerator, "CmdOrCtrl+,");
    assert.equal(findItem(file.submenu, "t:menuUpdatesUnavailable"), null, "updatesSupported omits the unavailable entry");
    assert.equal(findItem(file.submenu, "t:menuQuit").role, "quit");

    // Production build: no reload or DevTools entries in the View menu.
    const view = findItem(template, "t:menuView");
    assert.equal(
        view.submenu.some((item: any) => item.role === "reload" || item.role === "toggleDevTools"),
        false
    );

    const help = findItem(template, "t:menuHelp");
    const updatesItem = findItem(help.submenu, "t:menuCheckUpdates");
    assert.equal(updatesItem.enabled, true);
    assert.equal(typeof findItem(help.submenu, "t:menuAbout").click, "function");
    assert.equal(typeof updatesItem.click, "function");

    findItem(help.submenu, "t:menuAbout").click();
    updatesItem.click();
    findItem(file.submenu, "t:menuGenerate").click();
    findItem(file.submenu, "t:menuCopyPassword").click();
    findItem(file.submenu, "t:menuSettings").click();
    findItem(template[1].submenu, "t:menuCopy").click();
    assert.deepEqual(record.callbacks, ["about", "checkUpdates", "generate", "copyPassword", "settings", "copySelection"]);

    const menu = builder.build();
    assert.equal(record.templates.length, 1);
    assert.equal(record.installed[0], menu);
});

test("MenuBuilder handles macOS layout, dev entries, and unavailable updates", () => {
    const mac = createMenuBuilder({ isMac: true, isDev: true, updatesSupported: false, isPackaged: false });
    const template = mac.builder.buildTemplate();
    assert.equal(template[0].label, "2 Password");
    assert.ok(template[0].submenu.some((item: any) => item.role === "hide"));
    assert.ok(template[0].submenu.some((item: any) => item.role === "quit"));
    const unavailable = findItem(template[0].submenu, "t:menuUpdatesUnavailable");
    assert.ok(unavailable);
    assert.equal(unavailable.enabled, false);

    const view = findItem(template, "t:menuView");
    assert.ok(view.submenu.some((item: any) => item.role === "reload" && item.label === "t:menuReload"));
    assert.ok(view.submenu.some((item: any) => item.role === "toggleDevTools" && item.label === "t:menuDevTools"));

    // macOS uses Cmd+Q/close from the app menu and adds zoom in the Window menu.
    const file = findItem(template, "t:menuFile");
    assert.equal(
        file.submenu.some((item: any) => item.label === "t:menuCloseWindow" && item.role === "close"),
        true
    );
    const windowMenu = findItem(template, "t:menuWindow");
    assert.ok(windowMenu.submenu.some((item: any) => item.role === "zoom" && item.label === "t:menuZoom"));
    assert.equal(findItem(template, "t:menuHelp"), null, "macOS has no Help menu");
    assert.equal(findItem(template[0].submenu, "t:menuCheckUpdates"), null);

    const windows = createMenuBuilder({ updatesSupported: false, isPackaged: false });
    const winTemplate = windows.builder.buildTemplate();
    const winFile = findItem(winTemplate, "t:menuFile");
    const winUnavailable = findItem(winFile.submenu, "t:menuUpdatesUnavailable");
    assert.ok(winUnavailable);
    assert.equal(winUnavailable.enabled, false);
    const winHelp = findItem(winTemplate, "t:menuHelp");
    const winUpdates = winHelp.submenu.find((item: any) => item.label === "t:menuUpdatesUnavailable");
    assert.equal(winUpdates.enabled, false);

    // Unpackaged builds with update support available still disable the check until packaged.
    const unpackaged = createMenuBuilder({ updatesSupported: true, isPackaged: false });
    const unpackagedHelp = findItem(unpackaged.builder.buildTemplate(), "t:menuHelp");
    assert.equal(unpackagedHelp.submenu.find((item: any) => item.label === "t:menuCheckUpdates").enabled, false);
});

function createIpcHarness(overrides: any = {}) {
    const handlers = new Map();
    let handleCount = 0;
    const ipcMain = {
        handle(channel: any, handler: any) {
            if (handlers.has(channel)) {
                throw new Error(`Attempted to register a second handler for '${channel}'`);
            }
            handleCount++;
            handlers.set(channel, handler);
        }
    };
    const record: any = { clipboard: [], saved: [], settings: [] };
    const clipboardService = {
        async copyText(text: any, clearAfterMs: any) {
            record.clipboard.push({ text, clearAfterMs });
            return true;
        }
    };
    const settings = { language: "en", length: 16 };
    const settingsRepository = {
        get: () => ({ ...settings }),
        set(patch: any) {
            record.settings.push(patch);
            Object.assign(settings, patch);
            return { ...settings };
        }
    };
    const validEvent = { sender: { id: "main-window" } };
    const controller = new IpcController({
        ipcMain,
        isAuthorizedSender: (event: any) => event === validEvent,
        clipboardService,
        settingsRepository,
        onSettingsSaved: (next: any) => record.saved.push(next),
        ...overrides
    });
    return { controller, handlers, record, validEvent, handleCalls: () => handleCount };
}

test("IpcController registers the three channels and rejects unauthorized senders", async () => {
    const { controller, handlers, record, validEvent, handleCalls } = createIpcHarness();
    controller.register();
    controller.register();
    assert.equal(handleCalls(), 3, "register() must be idempotent");
    assert.deepEqual([...handlers.keys()].sort(), ["clipboard:write-text", "settings:load", "settings:save"]);

    const foreign = { sender: { id: "other" } };
    for (const [channel, args] of [
        ["clipboard:write-text", ["secret", 5000]],
        ["settings:load", []],
        ["settings:save", [{ language: "fr" }]]
    ]) {
        await assert.rejects(async () => handlers.get(channel)(foreign, ...args), /Unauthorized IPC sender/);
    }
    assert.deepEqual(record.clipboard, []);
    assert.deepEqual(record.settings, []);
    assert.deepEqual(record.saved, []);

    assert.equal(await handlers.get("clipboard:write-text")(validEvent, "secret", 5000), true);
    assert.deepEqual(record.clipboard, [{ text: "secret", clearAfterMs: 5000 }]);

    assert.deepEqual(handlers.get("settings:load")(validEvent), { language: "en", length: 16 });
    const saved = handlers.get("settings:save")(validEvent, { language: "fr" });
    assert.deepEqual(saved, { language: "fr", length: 16 });
    assert.deepEqual(record.settings, [{ language: "fr" }]);
    assert.deepEqual(record.saved, [{ language: "fr", length: 16 }]);
});

test("IpcController sanitizes non-object settings patches and reports missing services", async () => {
    const { controller, handlers, record, validEvent } = createIpcHarness();
    controller.register();

    for (const hostile of [null, undefined, "string", 42, ["array"]]) {
        handlers.get("settings:save")(validEvent, hostile);
    }
    assert.deepEqual(record.settings, [{}, {}, {}, {}, {}]);

    const missing = createIpcHarness({ clipboardService: null, settingsRepository: null });
    missing.controller.register();
    await assert.rejects(
        async () => missing.handlers.get("clipboard:write-text")(missing.validEvent, "secret", 5000),
        /Clipboard service is not initialized/
    );
    await assert.rejects(async () => missing.handlers.get("settings:load")(missing.validEvent), /Settings store is not initialized/);
    await assert.rejects(async () => missing.handlers.get("settings:save")(missing.validEvent, {}), /Settings store is not initialized/);
});
