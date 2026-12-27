"use strict";

const path = require("node:path");
const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, screen, session, nativeTheme } = require("electron");

const { I18nService } = require("./application/i18n-service.js");
const { SettingsRepository } = require("./application/settings-repository.js");
const { ClipboardService } = require("./application/clipboard-service.js");
const { UpdateService } = require("./application/update-service.js");
const { WindowManager } = require("./electron/window-manager.js");
const { MenuBuilder } = require("./electron/menu-builder.js");
const { IpcController } = require("./electron/ipc-controller.js");

/**
 * @typedef {import("./types/shared/settings").UserSettings} UserSettings
 * @typedef {import("./types/shared/settings").LanguageCode} LanguageCode
 */

const APP_ID = "com.abdo.twopassword";
const APP_TITLE = "2 Password";
// Developer mode (DevTools + update UI disabled) only applies to unpackaged runs.
// A packaged build ignores --dev so it always keeps production hardening and updates.
const isDev = !app.isPackaged && process.argv.includes("--dev");
const updatesSupported = !isDev;
const iconPath = path.join(__dirname, "assets", process.platform === "win32" ? "icon.ico" : "icon.png");

/** @type {import("electron").BrowserWindow | null} */
let mainWindow = null;
/** @type {InstanceType<typeof import("./application/settings-repository.js").SettingsRepository> | null} */
let settingsRepository = null;
/** @type {InstanceType<typeof import("./application/i18n-service.js").I18nService> | null} */
let i18nService = null;
/** @type {InstanceType<typeof import("./application/clipboard-service.js").ClipboardService> | null} */
let clipboardService = null;
/** @type {InstanceType<typeof import("./application/update-service.js").UpdateService> | null} */
let updateService = null;
/** @type {InstanceType<typeof import("./electron/window-manager.js").WindowManager> | null} */
let windowManager = null;
/** @type {InstanceType<typeof import("./electron/menu-builder.js").MenuBuilder> | null} */
let menuBuilder = null;
/** @type {InstanceType<typeof import("./electron/ipc-controller.js").IpcController> | null} */
let ipcController = null;

// Enable full sandboxing for every renderer before anything else.
app.enableSandbox();
app.setAppUserModelId(APP_ID);

// Packaged builds do not expose remote debugging endpoints, even when a local
// launcher passes Chromium's debugging switches on the command line.
if (app.isPackaged) {
    app.commandLine.removeSwitch("remote-debugging-port");
    app.commandLine.removeSwitch("remote-debugging-pipe");
}

/**
 * @param {string} key
 * @param {Record<string, string | number>} [vars]
 * @returns {string}
 */
function t(key, vars) {
    if (!i18nService) return key;
    return i18nService.t(key, vars);
}

/* ============================================================
   Single-instance lock: launching a second instance shows the existing window.
   ============================================================ */
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
    app.quit();
} else {
    app.on("second-instance", () => {
        if (!mainWindow) return;
        if (windowManager) windowManager.showMainWindow();
    });

    app.on("web-contents-created", (_event, contents) => {
        hardenWebContents(contents);
    });

    app.whenReady().then(() => {
        settingsRepository = new SettingsRepository(app.getPath("userData"));
        const initialSettings = settingsRepository.get();
        i18nService = new I18nService({ language: initialSettings.language });
        nativeTheme.themeSource = initialSettings.theme;

        clipboardService = new ClipboardService({
            clipboard,
            onCleared: () => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                    mainWindow.webContents.send("clipboard:cleared");
                }
            }
        });

        updateService = new UpdateService({
            supported: updatesSupported,
            isPackaged: app.isPackaged,
            i18n: i18nService,
            appVersion: app.getVersion(),
            showInfoDialog: showInfoDialog,
            showChoiceDialog: showChoiceDialog
        });

        windowManager = new WindowManager({
            BrowserWindow,
            screen,
            nativeTheme,
            appTitle: APP_TITLE,
            iconPath,
            preloadPath: path.join(__dirname, "preload.js"),
            indexHtmlPath: path.join(__dirname, "src", "index.html"),
            isDev,
            saveBounds: (bounds, immediate) => {
                requireSettingsRepository().set({ windowBounds: bounds }, { immediate });
            },
            onWindowCreated: (window) => {
                mainWindow = window;
            },
            onWindowClosed: (window) => {
                if (mainWindow === window) mainWindow = null;
            }
        });

        menuBuilder = new MenuBuilder({
            Menu,
            i18n: i18nService,
            appTitle: APP_TITLE,
            isMac: process.platform === "darwin",
            isDev,
            updatesSupported,
            isPackaged: app.isPackaged,
            onAbout: showAboutDialog,
            onCheckUpdates: checkForUpdates,
            onGenerate: requestNewPassword,
            onCopyPassword: requestCopyPassword,
            onSettings: requestSettings,
            onCopySelection: copySelection
        });

        ipcController = new IpcController({
            ipcMain,
            isAuthorizedSender,
            clipboardService,
            settingsRepository,
            onSettingsSaved: applySettings
        });

        registerIpcHandlers();
        configureSession();
        setupAutoUpdater();
        buildApplicationMenu();
        createMainWindow();

        app.on("activate", () => {
            if (BrowserWindow.getAllWindows().length === 0) {
                createMainWindow();
            }
        });
    });

    app.on("before-quit", (event) => {
        // A graceful quit is asynchronous while the clipboard is verified: prevent this
        // first pass, check the current clipboard, clear only a matching value, then quit.
        if (clipboardService) {
            const action = clipboardService.prepareQuit();
            if (action === "wait") {
                event.preventDefault();
                return;
            }
            if (action === "start") {
                event.preventDefault();
                clipboardService
                    .clearOnQuit()
                    .catch(() => false)
                    .then(() => {
                        app.quit();
                    });
                return;
            }
        }

        if (windowManager) windowManager.dispose();
        if (settingsRepository) settingsRepository.flush();
    });

    app.on("window-all-closed", () => {
        if (process.platform !== "darwin") {
            app.quit();
        }
    });
}

/* ============================================================
   Harden security for every renderer (not just the main window)
   ============================================================ */
/**
 * @param {import("electron").WebContents} contents
 * @param {string} targetUrl
 * @returns {boolean}
 */
function isSameLocalDocument(contents, targetUrl) {
    const current = contents.getURL().split("#")[0];
    return Boolean(current) && typeof targetUrl === "string" && targetUrl.split("#")[0] === current;
}

/**
 * @param {import("electron").WebContents} contents
 * @returns {void}
 */
function hardenWebContents(contents) {
    // Only allow reloading the same local page (for example, Ctrl+R in development mode).
    // Every other main-frame or sub-frame navigation is denied.
    contents.on("will-navigate", (event) => {
        if (isSameLocalDocument(contents, event.url)) return;
        event.preventDefault();
    });
    contents.on("will-frame-navigate", (event) => {
        if (event.isMainFrame && isSameLocalDocument(contents, event.url)) return;
        event.preventDefault();
    });
    contents.on("will-redirect", (event) => {
        event.preventDefault();
    });
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-attach-webview", (event) => {
        event.preventDefault();
    });

    // DevTools are disabled in packaged builds; also block the keyboard shortcuts that
    // could otherwise try to open an inspector window.
    contents.on("before-input-event", (event, input) => {
        if (isDev || input.type !== "keyDown") return;
        const key = String(input.key || "").toLowerCase();
        const devToolsShortcut =
            key === "f12" || (input.control && input.shift && (key === "i" || key === "j")) || (input.meta && input.alt && key === "i");
        if (devToolsShortcut) event.preventDefault();
    });
}

/* ============================================================
   Main window
   ============================================================ */
function createMainWindow() {
    if (!windowManager) {
        throw new Error("Window manager is not initialized");
    }
    return windowManager.createMainWindow();
}

/* ============================================================
   Session-level security settings
   ============================================================ */
function configureSession() {
    const defaultSession = session.defaultSession;

    // The app needs no browser permissions (camera, microphone, location, etc.).
    defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
        callback(false);
    });
    defaultSession.setPermissionCheckHandler(() => false);
    defaultSession.setDevicePermissionHandler(() => false);

    // Block any unexpected network request from renderers; the app is fully local.
    // (Updates run in the main process through the Node networking module and do not pass through this session.)
    defaultSession.webRequest.onBeforeRequest((details, callback) => {
        const allowed = details.url.startsWith("file://") || details.url.startsWith("devtools://") || details.url.startsWith("data:");
        callback({ cancel: !allowed });
    });
}

/* ============================================================
   IPC channels
   ============================================================ */
/**
 * @param {import("electron").IpcMainInvokeEvent} event
 * @returns {boolean}
 */
function isAuthorizedSender(event) {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
}

/**
 * Returns the initialized settings repository (created before IPC handlers are registered).
 * @returns {InstanceType<typeof import("./application/settings-repository.js").SettingsRepository>}
 */
function requireSettingsRepository() {
    if (!settingsRepository) {
        throw new Error("Settings store is not initialized");
    }
    return settingsRepository;
}

function registerIpcHandlers() {
    if (!ipcController) {
        throw new Error("IPC controller is not initialized");
    }
    ipcController.register();
}

/**
 * @param {UserSettings} next
 * @returns {void}
 */
function applySettings(next) {
    if (!i18nService) return;
    const previousLang = i18nService.language;
    const currentLang = i18nService.setLanguage(next.language);
    nativeTheme.themeSource = next.theme;

    if (!next.autoClear && clipboardService) {
        clipboardService.cancelPendingClear();
    }

    if (currentLang !== previousLang) {
        buildApplicationMenu();
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#0b1220" : "#e8eaed");
    }
}

/* ============================================================
   Automatic updates (modern installed builds only)
   ============================================================ */
function setupAutoUpdater() {
    if (!updateService) return;
    updateService.setup();
}

function checkForUpdates() {
    if (!updateService) return;
    updateService.checkForUpdates();
}

/* ============================================================
   Application menu (hidden by default and shown by pressing Alt)
   ============================================================ */
function buildApplicationMenu() {
    if (!menuBuilder) return;
    menuBuilder.build();
}

/**
 * @param {"menu:generate" | "menu:copy" | "menu:settings"} channel
 * @returns {void}
 */
function sendMenuCommand(channel) {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel);
    }
}

function requestNewPassword() {
    sendMenuCommand("menu:generate");
}

function requestCopyPassword() {
    sendMenuCommand("menu:copy");
}

function requestSettings() {
    sendMenuCommand("menu:settings");
}

function copySelection() {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.copy();
}

/* ============================================================
   Dialogs
   ============================================================ */
/**
 * @param {string} message
 * @param {string} [detail]
 * @param {import("electron").MessageBoxOptions["type"]} [type]
 * @returns {void}
 */
function showInfoDialog(message, detail, type = "info") {
    /** @type {import("electron").MessageBoxOptions} */
    const options = {
        type,
        title: APP_TITLE,
        message,
        detail,
        buttons: [t("buttonOk")],
        icon: iconPath,
        noLink: true
    };

    if (mainWindow && !mainWindow.isDestroyed()) {
        dialog.showMessageBox(mainWindow, options);
    } else {
        dialog.showMessageBox(options);
    }
}

/**
 * @param {string} message
 * @param {string} detail
 * @param {string[]} buttons
 * @param {number} cancelId
 * @returns {Promise<number>}
 */
function showChoiceDialog(message, detail, buttons, cancelId) {
    /** @type {import("electron").MessageBoxOptions} */
    const options = {
        type: "info",
        title: APP_TITLE,
        message,
        detail,
        buttons,
        defaultId: 0,
        cancelId,
        noLink: true
    };

    if (mainWindow && !mainWindow.isDestroyed()) {
        return dialog.showMessageBox(mainWindow, options).then((result) => result.response);
    }
    return dialog.showMessageBox(options).then((result) => result.response);
}

function showAboutDialog() {
    const lines = [`${t("versionLabel")} ${app.getVersion()}`, "", t("aboutDetailIntro"), t("aboutDetailPrivacy")];

    showInfoDialog(t("aboutTitle"), lines.join("\n"));
}
