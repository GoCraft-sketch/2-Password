"use strict";

const path = require("node:path");
const {
    app,
    BrowserWindow,
    Menu,
    clipboard,
    dialog,
    ipcMain,
    screen,
    session,
    nativeTheme
} = require("electron");

const i18n = require("./src/i18n");
const ClipboardPolicy = require("./src/clipboard-policy.js");
const { createSettingsStore, sanitizeBounds } = require("./settings-store");

const APP_ID = "com.abdo.twopassword";
const APP_TITLE = "2 Password";
// Developer mode (DevTools + update UI disabled) only applies to unpackaged runs.
// A packaged build ignores --dev so it always keeps production hardening and updates.
const isDev = !app.isPackaged && process.argv.includes("--dev");
const updatesSupported = !isDev;
const iconPath = path.join(
    __dirname,
    "assets",
    process.platform === "win32" ? "icon.ico" : "icon.png"
);

let mainWindow = null;
let settingsStore = null;
let settings = null;
let currentLang = "ar";
let autoUpdater = null;
let clipboardClearTimer = null;
let pendingClipboardText = null;
let clipboardQuitCheckInProgress = false;
let clipboardQuitCheckComplete = false;
let windowStateTimer = null;

// Enable full sandboxing for every renderer before anything else.
app.enableSandbox();
app.setAppUserModelId(APP_ID);

// Packaged builds do not expose remote debugging endpoints, even when a local
// launcher passes Chromium's debugging switches on the command line.
if (app.isPackaged) {
    app.commandLine.removeSwitch("remote-debugging-port");
    app.commandLine.removeSwitch("remote-debugging-pipe");
}

function t(key, vars) {
    return i18n.t(currentLang, key, vars);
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

        if (mainWindow.isMinimized()) {
            mainWindow.restore();
        }
        mainWindow.show();
        mainWindow.focus();
    });

    app.on("web-contents-created", (_event, contents) => {
        hardenWebContents(contents);
    });

    app.whenReady().then(() => {
        settingsStore = createSettingsStore(app.getPath("userData"));
        settings = settingsStore.get();
        currentLang = settings.language;
        nativeTheme.themeSource = settings.theme;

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
        if (!clipboardQuitCheckComplete && pendingClipboardText) {
            event.preventDefault();
            if (clipboardQuitCheckInProgress) return;

            clipboardQuitCheckInProgress = true;
            if (clipboardClearTimer) {
                clearTimeout(clipboardClearTimer);
                clipboardClearTimer = null;
            }
            clearPendingClipboard(pendingClipboardText, false)
                .catch(() => false)
                .then(() => {
                    clipboardQuitCheckInProgress = false;
                    clipboardQuitCheckComplete = true;
                    app.quit();
                });
            return;
        }

        if (clipboardClearTimer) {
            clearTimeout(clipboardClearTimer);
            clipboardClearTimer = null;
        }
        pendingClipboardText = null;
        if (windowStateTimer) {
            clearTimeout(windowStateTimer);
            windowStateTimer = null;
        }
        if (settingsStore) {
            settingsStore.flush();
        }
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
function isSameLocalDocument(contents, targetUrl) {
    const current = contents.getURL().split("#")[0];
    return Boolean(current) && typeof targetUrl === "string" && targetUrl.split("#")[0] === current;
}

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
            key === "f12" ||
            (input.control && input.shift && (key === "i" || key === "j")) ||
            (input.meta && input.alt && key === "i");
        if (devToolsShortcut) event.preventDefault();
    });
}

/* ============================================================
   Main window
   ============================================================ */
function createMainWindow() {
    const { workArea } = screen.getPrimaryDisplay();
    const fixedWidth = Math.min(760, workArea.width);
    const fixedHeight = Math.min(600, workArea.height);

    // The size is always fixed: saved bounds are not restored, so the app never opens maximized
    // if the user maximized it in an earlier version. The standard size is 760x600.
    const options = {
        width: fixedWidth,
        height: fixedHeight,
        center: true,
        show: false,
        title: APP_TITLE,
        icon: iconPath,
        backgroundColor: nativeTheme.shouldUseDarkColors ? "#0b1220" : "#e8eaed",
        autoHideMenuBar: true,
        webPreferences: {
            preload: path.join(__dirname, "preload.js"),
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
            devTools: isDev
        },
        resizable: false,
        maximizable: false,
        fullscreenable: false
    };

    const window = new BrowserWindow(options);
    mainWindow = window;

    // resizable:false blocks mouse dragging, but some platforms let the page change
    // the size programmatically through window.resizeTo; therefore the fixed size is always enforced.
    // (Electron ignores setSize when resizable=false, so the flag is enabled temporarily.)
    let normalizingFixedSize = false;
    const normalizeFixedSize = () => {
        if (normalizingFixedSize || window.isDestroyed()) return;
        normalizingFixedSize = true;
        try {
            const wasResizable = window.isResizable();
            if (!wasResizable) window.setResizable(true);
            window.setSize(fixedWidth, fixedHeight);
            if (!wasResizable) window.setResizable(false);
        } finally {
            normalizingFixedSize = false;
        }
    };
    const enforceFixedSize = () => {
        if (normalizingFixedSize || window.isDestroyed() || window.isMinimized() || window.isFullScreen()) return;
        const [currentWidth, currentHeight] = window.getSize();
        if (currentWidth === fixedWidth && currentHeight === fixedHeight) return;
        normalizeFixedSize();
    };
    window.on("will-resize", (event) => event.preventDefault());
    window.on("resize", enforceFixedSize);
    window.on("maximize", () => {
        if (window.isDestroyed()) return;
        window.unmaximize();
        normalizeFixedSize();
    });

    window.webContents.on("did-finish-load", () => {
        // If the theme changed before the page loaded, refresh the background color.
        if (!window.isDestroyed()) {
            window.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#0b1220" : "#e8eaed");
        }
    });

    window.once("ready-to-show", () => {
        window.show();
        // On Windows the frame can add a few pixels on first show; enforce the final size.
        normalizeFixedSize();
        setTimeout(() => {
            if (!window.isDestroyed()) normalizeFixedSize();
        }, 120);
    });

    const scheduleWindowStateSave = () => {
        if (windowStateTimer) clearTimeout(windowStateTimer);
        windowStateTimer = setTimeout(() => {
            windowStateTimer = null;
            saveWindowState(window);
        }, 350);
    };

    window.on("resize", scheduleWindowStateSave);
    window.on("move", scheduleWindowStateSave);

    window.on("close", () => {
        if (windowStateTimer) {
            clearTimeout(windowStateTimer);
            windowStateTimer = null;
        }
        saveWindowState(window, true);
    });

    window.on("closed", () => {
        if (mainWindow === window) {
            mainWindow = null;
        }
    });

    window.loadFile(path.join(__dirname, "src", "index.html"));
}

function saveWindowState(window, immediate = false) {
    if (!window || window.isDestroyed() || !settingsStore) return;

    const bounds = sanitizeBounds({
        ...window.getNormalBounds(),
        maximized: window.isMaximized()
    });
    if (!bounds) return;

    settings = settingsStore.set({ windowBounds: bounds }, { immediate });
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
        const allowed =
            details.url.startsWith("file://") ||
            details.url.startsWith("devtools://") ||
            details.url.startsWith("data:");
        callback({ cancel: !allowed });
    });
}

/* ============================================================
   IPC channels
   ============================================================ */
function isAuthorizedSender(event) {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
}

// Electron 45 clipboard APIs return Promises; await them while keeping call sites async.
async function writeClipboardText(text) {
    await clipboard.writeText(text);
}

function cancelClipboardClear() {
    if (clipboardClearTimer) {
        clearTimeout(clipboardClearTimer);
        clipboardClearTimer = null;
    }
    pendingClipboardText = null;
}

// Clears the clipboard only if it still holds expectedText. Never writes or clears
// when the read fails, the API is unavailable, or another program replaced the text.
async function clearPendingClipboard(expectedText, notifyRenderer) {
    if (!expectedText) return false;

    let result;
    try {
        result = await ClipboardPolicy.clearIfUnchanged(clipboard, expectedText);
    } catch (error) {
        result = { status: ClipboardPolicy.STATUS.UNVERIFIED };
    }

    // If a newer copy replaced the pending text while the read was in flight,
    // keep that newer pending state untouched.
    const stillPending = pendingClipboardText === expectedText;
    if (stillPending) {
        pendingClipboardText = null;
    }

    const cleared = result.status === ClipboardPolicy.STATUS.CLEARED;
    if (cleared && stillPending && notifyRenderer && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("clipboard:cleared");
    }
    return cleared;
}

function registerIpcHandlers() {
    ipcMain.handle("clipboard:write-text", async (event, text, clearAfterMs) => {
        if (!isAuthorizedSender(event)) {
            throw new Error("Unauthorized IPC sender");
        }
        if (typeof text !== "string" || text.length === 0 || text.length > 10000) {
            return false;
        }

        try {
            await writeClipboardText(text);
        } catch (error) {
            console.error("Clipboard write failed:", error.message);
            return false;
        }

        cancelClipboardClear();

        const delay = Number(clearAfterMs);
        if (Number.isFinite(delay) && delay >= 1000 && delay <= 600000) {
            pendingClipboardText = text;
            clipboardClearTimer = setTimeout(() => {
                clipboardClearTimer = null;
                const expected = pendingClipboardText;
                clearPendingClipboard(expected, true).catch(() => {});
            }, delay);
        }

        return true;
    });

    ipcMain.handle("settings:load", (event) => {
        if (!isAuthorizedSender(event)) {
            throw new Error("Unauthorized IPC sender");
        }
        return settingsStore.get();
    });

    ipcMain.handle("settings:save", (event, patch) => {
        if (!isAuthorizedSender(event)) {
            throw new Error("Unauthorized IPC sender");
        }
        const next = settingsStore.set(patch && typeof patch === "object" ? patch : {});
        applySettings(next);
        return next;
    });
}

function applySettings(next) {
    const previousLang = currentLang;
    settings = next;
    currentLang = next.language;
    nativeTheme.themeSource = next.theme;

    if (!next.autoClear) {
        cancelClipboardClear();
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
    if (!updatesSupported) return;

    try {
        autoUpdater = require("electron-updater").autoUpdater;
    } catch (error) {
        console.error("Auto updater is unavailable:", error.message);
        return;
    }

    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;

    autoUpdater.on("update-not-available", () => {
        showInfoDialog(t("updateNotAvailableTitle"), t("updateNotAvailableDetail", { version: app.getVersion() }));
    });

    autoUpdater.on("update-available", async (info) => {
        const version = (info && info.version) || "";
        const choice = await showChoiceDialog(
            t("updateAvailableTitle"),
            t("updateAvailableDetail", { version }),
            [t("updateDownload"), t("updateLater")],
            1
        );
        if (choice === 0 && autoUpdater) {
            autoUpdater.downloadUpdate().catch(() => {});
        }
    });

    autoUpdater.on("update-downloaded", async (info) => {
        const version = (info && info.version) || "";
        const choice = await showChoiceDialog(
            t("updateDownloadedTitle"),
            t("updateDownloadedDetail", { version }),
            [t("updateRestart"), t("updateLater")],
            1
        );
        if (choice === 0 && autoUpdater) {
            setImmediate(() => autoUpdater.quitAndInstall());
        }
    });

    autoUpdater.on("error", (error) => {
        const extra = error && error.message ? `\n\n(${String(error.message).slice(0, 240)})` : "";
        showInfoDialog(t("updateErrorTitle"), t("updateErrorDetail") + extra, "error");
    });
}

function checkForUpdates() {
    if (!updatesSupported || !app.isPackaged || !autoUpdater) {
        showInfoDialog(t("updateUnavailableTitle"), t("updateUnavailableDetail"));
        return;
    }

    autoUpdater.checkForUpdates().catch(() => {
        // The "error" event displays the appropriate message.
    });
}

/* ============================================================
   Application menu (hidden by default and shown by pressing Alt)
   ============================================================ */
function buildApplicationMenu() {
    const isMac = process.platform === "darwin";

    const template = [];

    if (isMac) {
        template.push({
            label: APP_TITLE,
            submenu: [
                { label: t("menuAppAbout"), click: showAboutDialog },
                { type: "separator" },
                {
                    label: updatesSupported ? t("menuCheckUpdates") : t("menuUpdatesUnavailable"),
                    enabled: updatesSupported,
                    click: checkForUpdates
                },
                { type: "separator" },
                { role: "hide", label: t("menuHide") },
                { role: "hideOthers", label: t("menuHideOthers") },
                { role: "unhide", label: t("menuShowAll") },
                { type: "separator" },
                { role: "quit", label: t("menuQuit") }
            ]
        });
    }

    template.push(
        {
            label: t("menuFile"),
            submenu: [
                {
                    label: t("menuGenerate"),
                    accelerator: "CmdOrCtrl+G",
                    click: requestNewPassword
                },
                {
                    label: t("menuCopyPassword"),
                    accelerator: "CmdOrCtrl+Shift+C",
                    click: requestCopyPassword
                },
                {
                    label: t("menuSettings"),
                    accelerator: "CmdOrCtrl+,",
                    click: requestSettings
                },
                ...(!isMac && !updatesSupported
                    ? [{ type: "separator" }, { label: t("menuUpdatesUnavailable"), enabled: false }]
                    : []),
                { type: "separator" },
                isMac
                    ? { role: "close", label: t("menuCloseWindow") }
                    : { role: "quit", label: t("menuQuit") }
            ]
        },
        {
            label: t("menuEdit"),
            submenu: [
                { role: "undo", label: t("menuUndo"), accelerator: "CmdOrCtrl+Z" },
                { role: "redo", label: t("menuRedo"), accelerator: "CmdOrCtrl+Shift+Z" },
                { type: "separator" },
                { role: "cut", label: t("menuCut"), accelerator: "CmdOrCtrl+X" },
                // No default accelerator: Ctrl/Cmd+C is handled by the renderer to copy the password or selected text.
                { label: t("menuCopy"), click: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.copy(); } },
                { role: "paste", label: t("menuPaste"), accelerator: "CmdOrCtrl+V" },
                { role: "selectAll", label: t("menuSelectAll"), accelerator: "CmdOrCtrl+A" }
            ]
        },
        {
            label: t("menuView"),
            submenu: [
                ...(isDev
                    ? [
                        { role: "reload", label: t("menuReload") },
                        { role: "toggleDevTools", label: t("menuDevTools") },
                        { type: "separator" }
                    ]
                    : []),
                { role: "resetZoom", label: t("menuActualSize") },
                { role: "zoomIn", label: t("menuZoomIn") },
                { role: "zoomOut", label: t("menuZoomOut") },
                { type: "separator" },
                { role: "togglefullscreen", label: t("menuFullscreen") }
            ]
        },
        {
            label: t("menuWindow"),
            submenu: [
                { role: "minimize", label: t("menuMinimize") },
                ...(isMac ? [{ role: "zoom", label: t("menuZoom") }] : []),
                { role: "close", label: t("menuClose") }
            ]
        },
        ...(!isMac
            ? [
                {
                    label: t("menuHelp"),
                    submenu: [
                        { label: t("menuAbout"), click: showAboutDialog },
                        {
                            label: updatesSupported ? t("menuCheckUpdates") : t("menuUpdatesUnavailable"),
                            enabled: updatesSupported && app.isPackaged,
                            click: checkForUpdates
                        }
                    ]
                }
            ]
            : [])
    );

    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function requestNewPassword() {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("menu:generate");
    }
}

function requestCopyPassword() {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("menu:copy");
    }
}

function requestSettings() {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("menu:settings");
    }
}

/* ============================================================
   Dialogs
   ============================================================ */
function showInfoDialog(message, detail, type = "info") {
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

function showChoiceDialog(message, detail, buttons, cancelId) {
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
    const lines = [
        `${t("versionLabel")} ${app.getVersion()}`,
        "",
        t("aboutDetailIntro"),
        t("aboutDetailPrivacy")
    ];

    showInfoDialog(t("aboutTitle"), lines.join("\n"));
}
