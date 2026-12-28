"use strict";

/**
 * Electron window manager.
 *
 * Owns BrowserWindow creation, the hardened webPreferences baseline, the fixed
 * 760x600 window size (including programmatic resize attempts), and debounced
 * window-bounds persistence. Electron primitives are injected so the class can
 * be unit-tested without launching the runtime.
 */

import type { BrowserWindow as BrowserWindowInstance, BrowserWindowConstructorOptions, NativeTheme, Screen } from "electron";
import { sanitizeBounds } from "../settings-store.js";
import type { WindowBounds } from "../types/shared/settings.js";

type BrowserWindowConstructor = new (options: BrowserWindowConstructorOptions) => BrowserWindowInstance;
type TimerHandle = ReturnType<typeof setTimeout>;

export interface WindowManagerOptions {
    BrowserWindow: BrowserWindowConstructor;
    screen: Screen;
    nativeTheme: NativeTheme;
    appTitle: string;
    iconPath: string;
    preloadPath: string;
    indexHtmlPath: string;
    isDev: boolean;
    saveBounds: (bounds: WindowBounds, immediate?: boolean) => void;
    onWindowCreated?: (window: BrowserWindowInstance) => void;
    onWindowClosed?: (window: BrowserWindowInstance) => void;
    setTimeoutFn?: (callback: () => void, ms: number) => TimerHandle;
    clearTimeoutFn?: (handle: TimerHandle) => void;
    logger?: Pick<Console, "error">;
}

const FIXED_WIDTH = 760;
const FIXED_HEIGHT = 600;
const DARK_BACKGROUND = "#0b1220";
const LIGHT_BACKGROUND = "#e8eaed";
const WINDOW_STATE_SAVE_DELAY_MS = 350;
const READY_TO_SHOW_RESIZE_DELAY_MS = 120;

export class WindowManager {
    #BrowserWindow: BrowserWindowConstructor;
    #screen: Screen;
    #nativeTheme: NativeTheme;
    #appTitle: string;
    #iconPath: string;
    #preloadPath: string;
    #indexHtmlPath: string;
    #isDev: boolean;
    #saveBounds: (bounds: WindowBounds, immediate?: boolean) => void;
    #onWindowCreated: ((window: BrowserWindowInstance) => void) | undefined;
    #onWindowClosed: ((window: BrowserWindowInstance) => void) | undefined;
    #setTimeoutFn: (callback: () => void, ms: number) => TimerHandle;
    #clearTimeoutFn: (handle: TimerHandle) => void;
    #logger: Pick<Console, "error">;
    #window: BrowserWindowInstance | null = null;
    #windowStateTimer: TimerHandle | null = null;

    constructor(options: WindowManagerOptions) {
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
        this.#logger = options.logger || console;
    }

    get window(): BrowserWindowInstance | null {
        return this.#window;
    }

    /**
     * Creates the fixed-size main window and attaches lifecycle handlers.
     */
    createMainWindow(): BrowserWindowInstance {
        // Single-window invariant: never replace a live window reference.
        const existing = this.#window;
        if (existing && !existing.isDestroyed()) {
            return existing;
        }

        const { workArea } = this.#screen.getPrimaryDisplay();
        const fixedWidth = Math.min(FIXED_WIDTH, workArea.width);
        const fixedHeight = Math.min(FIXED_HEIGHT, workArea.height);
        const isDev = this.#isDev;

        // The size is always fixed: saved bounds are not restored, so the app never opens maximized
        // if the user maximized it in an earlier version. The standard size is 760x600.
        const options: BrowserWindowConstructorOptions = {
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

        const loaded = window.loadFile(this.#indexHtmlPath) as Promise<unknown> | undefined;
        if (loaded && typeof loaded.catch === "function") {
            loaded.catch((error: unknown) => {
                this.#logger.error("Failed to load main window:", error instanceof Error ? error.message : String(error));
            });
        }
        return window;
    }

    /**
     * Brings the existing window to the front for a second-instance launch.
     * Returns true when a live window was shown.
     */
    showMainWindow(): boolean {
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
     */
    dispose(): void {
        if (this.#windowStateTimer) {
            this.#clearTimeoutFn(this.#windowStateTimer);
            this.#windowStateTimer = null;
        }
    }

    #saveWindowState(window: BrowserWindowInstance, immediate = false): void {
        if (!window || window.isDestroyed()) return;

        const bounds = sanitizeBounds({
            ...window.getNormalBounds(),
            maximized: window.isMaximized()
        });
        if (!bounds) return;

        this.#saveBounds(bounds, immediate);
    }
}
