"use strict";

import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, screen, session, nativeTheme } from "electron";
import type { IpcMainInvokeEvent, MessageBoxOptions, WebContents } from "electron";

import { I18nService } from "./application/i18n-service.js";
import { SettingsRepository } from "./application/settings-repository.js";
import { ClipboardService } from "./application/clipboard-service.js";
import { UpdateService } from "./application/update-service.js";
import { WindowManager } from "./electron/window-manager.js";
import { MenuBuilder } from "./electron/menu-builder.js";
import { IpcController } from "./electron/ipc-controller.js";
import type { UserSettings } from "./types/shared/settings.js";

const APP_ID = "com.abdo.twopassword";
const APP_TITLE = "2 Password";
// Developer mode (DevTools + update UI disabled) only applies to unpackaged runs.
// A packaged build ignores --dev so it always keeps production hardening and updates.
const isDev = !app.isPackaged && process.argv.includes("--dev");
const updatesSupported = !isDev;
const iconPath = path.join(__dirname, "assets", process.platform === "win32" ? "icon.ico" : "icon.png");
const APP_ROOT_PATH = path.resolve(__dirname);

/**
 * Returns true only for file:// URLs that resolve inside the application
 * directory (src/index.html and its local assets). Traversal, sibling prefixes,
 * malformed URLs, and arbitrary local files are rejected.
 */
function isAllowedLocalFileUrl(url: string): boolean {
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== "file:") return false;
        const target = path.resolve(fileURLToPath(parsed));
        if (process.platform === "win32") {
            const root = APP_ROOT_PATH.toLowerCase();
            const candidate = target.toLowerCase();
            return candidate === root || candidate.startsWith(root + path.sep);
        }
        return target === APP_ROOT_PATH || target.startsWith(APP_ROOT_PATH + path.sep);
    } catch (error) {
        return false;
    }
}

let mainWindow: BrowserWindow | null = null;
let settingsRepository: SettingsRepository | null = null;
let i18nService: I18nService | null = null;
let clipboardService: ClipboardService | null = null;
let updateService: UpdateService | null = null;
let windowManager: WindowManager | null = null;
let menuBuilder: MenuBuilder | null = null;
let ipcController: IpcController | null = null;

// Enable full sandboxing for every renderer before anything else.
app.enableSandbox();
app.setAppUserModelId(APP_ID);

// Packaged builds do not expose remote debugging endpoints, even when a local
// launcher passes Chromium's debugging switches on the command line.
if (app.isPackaged) {
    app.commandLine.removeSwitch("remote-debugging-port");
    app.commandLine.removeSwitch("remote-debugging-pipe");
    app.commandLine.removeSwitch("inspect");
    app.commandLine.removeSwitch("inspect-brk");
}

function t(key: string, vars?: Record<string, string | number>): string {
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
        if (clipboardService) clipboardService.dispose();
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
function isSameLocalDocument(contents: WebContents, targetUrl: string): boolean {
    const current = contents.getURL().split("#")[0];
    return Boolean(current) && typeof targetUrl === "string" && targetUrl.split("#")[0] === current;
}

function hardenWebContents(contents: WebContents): void {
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
function createMainWindow(): BrowserWindow {
    if (!windowManager) {
        throw new Error("Window manager is not initialized");
    }
    return windowManager.createMainWindow();
}

/* ============================================================
   Session-level security settings
   ============================================================ */
function configureSession(): void {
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
        const allowed =
            (details.url.startsWith("file://") && isAllowedLocalFileUrl(details.url)) ||
            details.url.startsWith("data:") ||
            (isDev && details.url.startsWith("devtools://"));
        callback({ cancel: !allowed });
    });
}

/* ============================================================
   IPC channels
   ============================================================ */
function isAuthorizedSender(event: IpcMainInvokeEvent): boolean {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
}

/**
 * Returns the initialized settings repository (created before IPC handlers are registered).
 */
function requireSettingsRepository(): SettingsRepository {
    if (!settingsRepository) {
        throw new Error("Settings store is not initialized");
    }
    return settingsRepository;
}

function registerIpcHandlers(): void {
    if (!ipcController) {
        throw new Error("IPC controller is not initialized");
    }
    ipcController.register();
}

function applySettings(next: UserSettings): void {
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
function setupAutoUpdater(): void {
    if (!updateService) return;
    updateService.setup();
}

function checkForUpdates(): void {
    if (!updateService) return;
    updateService.checkForUpdates();
}

/* ============================================================
   Application menu (hidden by default and shown by pressing Alt)
   ============================================================ */
function buildApplicationMenu(): void {
    if (!menuBuilder) return;
    menuBuilder.build();
}

function sendMenuCommand(channel: "menu:generate" | "menu:copy" | "menu:settings"): void {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel);
    }
}

function requestNewPassword(): void {
    sendMenuCommand("menu:generate");
}

function requestCopyPassword(): void {
    sendMenuCommand("menu:copy");
}

function requestSettings(): void {
    sendMenuCommand("menu:settings");
}

function copySelection(): void {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.copy();
}

/* ============================================================
   Dialogs
   ============================================================ */
function showInfoDialog(message: string, detail?: string, type: MessageBoxOptions["type"] = "info"): void {
    const options: MessageBoxOptions = {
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

function showChoiceDialog(message: string, detail: string, buttons: string[], cancelId: number): Promise<number> {
    const options: MessageBoxOptions = {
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

function showAboutDialog(): void {
    const lines = [`${t("versionLabel")} ${app.getVersion()}`, "", t("aboutDetailIntro"), t("aboutDetailPrivacy")];

    showInfoDialog(t("aboutTitle"), lines.join("\n"));
}
