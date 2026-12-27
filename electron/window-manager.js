"use strict";

/**
 * Electron window manager.
 *
 * Owns BrowserWindow creation, the hardened webPreferences baseline, the fixed
 * 760x600 window size (including programmatic resize attempts), and debounced
 * window-bounds persistence. Electron primitives are injected so the class can
 * be unit-tested without launching the runtime.
 */

const { sanitizeBounds } = require("../settings-store.js");

/**
 * @typedef {import("electron").BrowserWindow} BrowserWindowInstance
 * @typedef {import("electron").BrowserWindowConstructorOptions} BrowserWindowOptions
 * @typedef {import("electron").NativeTheme} NativeThemeLike
 * @typedef {import("electron").Screen} ScreenLike
 * @typedef {new (options: BrowserWindowOptions) => BrowserWindowInstance} BrowserWindowConstructor
 * @typedef {import("../types/shared/settings").WindowBounds} WindowBounds
 * @typedef {ReturnType<typeof setTimeout>} TimerHandle
 */

/**
 * @typedef {{
 *     BrowserWindow: BrowserWindowConstructor,
 *     screen: ScreenLike,
 *     nativeTheme: NativeThemeLike,
 *     appTitle: string,
 *     iconPath: string,
 *     preloadPath: string,
 *     indexHtmlPath: string,
 *     isDev: boolean,
 *     saveBounds: (bounds: WindowBounds, immediate?: boolean) => void,
 *     onWindowCreated?: (window: BrowserWindowInstance) => void,
 *     onWindowClosed?: (window: BrowserWindowInstance) => void,
 *     setTimeoutFn?: (callback: () => void, ms: number) => TimerHandle,
 *     clearTimeoutFn?: (handle: TimerHandle) => void
 * }} WindowManagerOptions
 */

const FIXED_WIDTH = 760;
const FIXED_HEIGHT = 600;
const DARK_BACKGROUND = "#0b1220";
const LIGHT_BACKGROUND = "#e8eaed";
const WINDOW_STATE_SAVE_DELAY_MS = 350;
const READY_TO_SHOW_RESIZE_DELAY_MS = 120;

class WindowManager {
    /** @type {BrowserWindowConstructor} */
    #BrowserWindow;
    /** @type {ScreenLike} */
    #screen;
    /** @type {NativeThemeLike} */
    #nativeTheme;
    /** @type {string} */
    #appTitle;
    /** @type {string} */
    #iconPath;
    /** @type {string} */
    #preloadPath;
    /** @type {string} */
    #indexHtmlPath;
    /** @type {boolean} */
    #isDev;
    /** @type {(bounds: WindowBounds, immediate?: boolean) => void} */
    #saveBounds;
    /** @type {((window: BrowserWindowInstance) => void) | undefined} */
    #onWindowCreated;
    /** @type {((window: BrowserWindowInstance) => void) | undefined} */
    #onWindowClosed;
    /** @type {(callback: () => void, ms: number) => TimerHandle} */
    #setTimeoutFn;
    /** @type {(handle: TimerHandle) => void} */
    #clearTimeoutFn;
    /** @type {BrowserWindowInstance | null} */
    #window = null;
    /** @type {TimerHandle | null} */
    #windowStateTimer = null;

    /** @param {WindowManagerOptions} options */
    constructor(options) {
        this.#BrowserWindow = options.BrowserWindow;
        this.#screen = options.screen;
        this.#nativeTheme = options.nativeTheme;
        this.#appTitle = options.appTitle;
        this.#iconPath = options.iconPath;
        this.#preloadPath = options.preloadPath;
        this.#indexHtmlPath = options.indexHtmlPath;
        this.#isDev = options.isDev;
        this.#saveBounds = options.saveBounds;
        this.#onWindowCreated = options.onWindowCreated;
        this.#onWindowClosed = options.onWindowClosed;
        this.#setTimeoutFn = options.setTimeoutFn || ((callback, ms) => setTimeout(callback, ms));
        this.#clearTimeoutFn = options.clearTimeoutFn || ((handle) => clearTimeout(handle));
    }

    /** @returns {BrowserWindowInstance | null} */
    get window() {
        return this.#window;
    }

    /**
     * Creates the fixed-size main window and attaches lifecycle handlers.
     *
     * @returns {BrowserWindowInstance}
     */
    createMainWindow() {
        const { workArea } = this.#screen.getPrimaryDisplay();
        const fixedWidth = Math.min(FIXED_WIDTH, workArea.width);
        const fixedHeight = Math.min(FIXED_HEIGHT, workArea.height);
        const isDev = this.#isDev;

        // The size is always fixed: saved bounds are not restored, so the app never opens maximized
        // if the user maximized it in an earlier version. The standard size is 760x600.
        /** @type {BrowserWindowOptions} */
        const options = {
            width: fixedWidth,
            height: fixedHeight,
            center: true,
            show: false,
            title: this.#appTitle,
            icon: this.#iconPath,
            backgroundColor: this.#nativeTheme.shouldUseDarkColors ? DARK_BACKGROUND : LIGHT_BACKGROUND,
            autoHideMenuBar: true,
            webPreferences: {
                preload: this.#preloadPath,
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

        const window = new this.#BrowserWindow(options);
        this.#window = window;
        if (this.#onWindowCreated) this.#onWindowCreated(window);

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
                window.setBackgroundColor(this.#nativeTheme.shouldUseDarkColors ? DARK_BACKGROUND : LIGHT_BACKGROUND);
            }
        });

        window.once("ready-to-show", () => {
            window.show();
            // On Windows the frame can add a few pixels on first show; enforce the final size.
            normalizeFixedSize();
            this.#setTimeoutFn(() => {
                if (!window.isDestroyed()) normalizeFixedSize();
            }, READY_TO_SHOW_RESIZE_DELAY_MS);
        });

        const scheduleWindowStateSave = () => {
            if (this.#windowStateTimer) this.#clearTimeoutFn(this.#windowStateTimer);
            this.#windowStateTimer = this.#setTimeoutFn(() => {
                this.#windowStateTimer = null;
                this.#saveWindowState(window);
            }, WINDOW_STATE_SAVE_DELAY_MS);
        };

        window.on("resize", scheduleWindowStateSave);
        window.on("move", scheduleWindowStateSave);

        window.on("close", () => {
            if (this.#windowStateTimer) {
                this.#clearTimeoutFn(this.#windowStateTimer);
                this.#windowStateTimer = null;
            }
            this.#saveWindowState(window, true);
        });

        window.on("closed", () => {
            if (this.#window === window) {
                this.#window = null;
            }
            if (this.#onWindowClosed) this.#onWindowClosed(window);
        });

        window.loadFile(this.#indexHtmlPath);
        return window;
    }

    /**
     * Brings the existing window to the front for a second-instance launch.
     *
     * @returns {boolean} true when a live window was shown.
     */
    showMainWindow() {
        const window = this.#window;
        if (!window || window.isDestroyed()) return false;
        if (window.isMinimized()) {
            window.restore();
        }
        window.show();
        window.focus();
        return true;
    }

    /**
     * Clears pending timers during shutdown without writing another settings update.
     *
     * @returns {void}
     */
    dispose() {
        if (this.#windowStateTimer) {
            this.#clearTimeoutFn(this.#windowStateTimer);
            this.#windowStateTimer = null;
        }
    }

    /**
     * @param {BrowserWindowInstance} window
     * @param {boolean} [immediate]
     * @returns {void}
     */
    #saveWindowState(window, immediate = false) {
        if (!window || window.isDestroyed()) return;

        const bounds = sanitizeBounds({
            ...window.getNormalBounds(),
            maximized: window.isMaximized()
        });
        if (!bounds) return;

        this.#saveBounds(bounds, immediate);
    }
}

module.exports = {
    WindowManager
};
