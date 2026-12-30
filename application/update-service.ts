"use strict";

/**
 * Application-layer update service.
 *
 * Wraps `electron-updater` behind an injected updater loader and dialog
 * callbacks. No network request is made during construction or setup; checks
 * only run when the user explicitly requests them from the menu.
 */

import type { TextTranslator } from "../types/shared/facades.js";

export type MessageBoxType = "none" | "info" | "error" | "question" | "warning";

export type UpdateTranslator = TextTranslator;

/** Release metadata carried by electron-updater's update events. */
export interface UpdateInfoLike {
    version?: string;
}

/** Event-specific listener signatures used by the updater adapter. */
export interface AutoUpdaterEvents {
    "update-not-available": (info?: UpdateInfoLike | null) => void;
    "update-available": (info?: UpdateInfoLike | null) => void;
    "update-downloaded": (info?: UpdateInfoLike | null) => void;
    error: (error?: unknown) => void;
}

export interface AutoUpdaterLike {
    autoDownload: boolean;
    autoInstallOnAppQuit: boolean;
    allowPrerelease: boolean;
    allowDowngrade: boolean;
    on<E extends keyof AutoUpdaterEvents>(event: E, listener: AutoUpdaterEvents[E]): unknown;
    downloadUpdate(): Promise<unknown>;
    quitAndInstall(): void;
    checkForUpdates(): Promise<unknown>;
}

function defaultLoadUpdater(): AutoUpdaterLike {
    return require("electron-updater").autoUpdater as AutoUpdaterLike;
}

/** Replaces ASCII control characters so updater error text stays single-line and safe to display. */
function flattenControlCharacters(value: string): string {
    let result = "";
    for (const char of value) {
        const code = char.charCodeAt(0);
        result += code < 0x20 || code === 0x7f ? " " : char;
    }
    return result;
}

export interface UpdateServiceOptions {
    supported?: boolean;
    isPackaged?: boolean;
    i18n: UpdateTranslator;
    appVersion: string;
    showInfoDialog: (message: string, detail?: string, type?: MessageBoxType) => void;
    showChoiceDialog: (message: string, detail: string, buttons: string[], cancelId: number) => Promise<number>;
    loadUpdater?: () => AutoUpdaterLike;
    setImmediateFn?: (callback: () => void) => void;
    logger?: Pick<Console, "error">;
}

export class UpdateService {
    #supported: boolean;
    #isPackaged: boolean;
    #i18n: UpdateTranslator;
    #appVersion: string;
    #showInfoDialog: (message: string, detail?: string, type?: MessageBoxType) => void;
    #showChoiceDialog: (message: string, detail: string, buttons: string[], cancelId: number) => Promise<number>;
    #loadUpdater: () => AutoUpdaterLike;
    #setImmediateFn: (callback: () => void) => void;
    #logger: Pick<Console, "error">;
    #autoUpdater: AutoUpdaterLike | null = null;
    #setupComplete = false;

    constructor(options: UpdateServiceOptions) {
        this.#supported = options.supported !== false;
        this.#isPackaged = options.isPackaged === true;
        this.#i18n = options.i18n;
        this.#appVersion = options.appVersion;
        this.#showInfoDialog = options.showInfoDialog;
        this.#showChoiceDialog = options.showChoiceDialog;
        this.#loadUpdater = options.loadUpdater || defaultLoadUpdater;
        this.#setImmediateFn = options.setImmediateFn || ((callback) => setImmediate(callback));
        this.#logger = options.logger || console;
    }

    get autoUpdater(): AutoUpdaterLike | null {
        return this.#autoUpdater;
    }

    #t(key: string, vars?: Record<string, string | number>): string {
        return this.#i18n.t(key, vars);
    }

    #logError(context: string, error: unknown): void {
        this.#logger.error(context, error instanceof Error ? error.message : String(error));
    }

    async #handleUpdateAvailable(info?: UpdateInfoLike | null): Promise<void> {
        try {
            const version = info && info.version ? String(info.version) : "";
            const choice = await this.#showChoiceDialog(
                this.#t("updateAvailableTitle"),
                this.#t("updateAvailableDetail", { version }),
                [this.#t("updateDownload"), this.#t("updateLater")],
                1
            );
            const activeUpdater = this.#autoUpdater;
            if (choice === 0 && activeUpdater) {
                activeUpdater.downloadUpdate().catch((error) => this.#logError("Update download failed:", error));
            }
        } catch (error) {
            this.#logError("Update dialog failed:", error);
        }
    }

    async #handleUpdateDownloaded(info?: UpdateInfoLike | null): Promise<void> {
        try {
            const version = info && info.version ? String(info.version) : "";
            const choice = await this.#showChoiceDialog(
                this.#t("updateDownloadedTitle"),
                this.#t("updateDownloadedDetail", { version }),
                [this.#t("updateRestart"), this.#t("updateLater")],
                1
            );
            const activeUpdater = this.#autoUpdater;
            if (choice === 0 && activeUpdater) {
                this.#setImmediateFn(() => activeUpdater.quitAndInstall());
            }
        } catch (error) {
            this.#logError("Update dialog failed:", error);
        }
    }

    /**
     * Initializes electron-updater and registers its event handlers. Returns
     * false when updates are disabled or the updater module cannot be loaded.
     * Calling setup() again after a successful initialization is a no-op.
     */
    setup(): boolean {
        if (!this.#supported) return false;
        if (this.#setupComplete && this.#autoUpdater) return true;

        let updater: AutoUpdaterLike;
        try {
            updater = this.#loadUpdater();
        } catch (error) {
            this.#logger.error("Auto updater is unavailable:", error instanceof Error ? error.message : String(error));
            return false;
        }
        if (!updater) {
            this.#logger.error("Auto updater is unavailable:", "updater module did not return an instance");
            return false;
        }

        this.#autoUpdater = updater;
        updater.autoDownload = false;
        updater.autoInstallOnAppQuit = true;
        updater.allowPrerelease = false;
        updater.allowDowngrade = false;

        updater.on("update-not-available", () => {
            this.#showInfoDialog(this.#t("updateNotAvailableTitle"), this.#t("updateNotAvailableDetail", { version: this.#appVersion }));
        });

        updater.on("update-available", (info) => this.#handleUpdateAvailable(info));

        updater.on("update-downloaded", (info) => this.#handleUpdateDownloaded(info));

        updater.on("error", (error) => {
            const message = error && typeof error === "object" && "message" in error ? (error as { message?: unknown }).message : undefined;
            const raw = message ? flattenControlCharacters(String(message)).slice(0, 240) : "";
            const extra = raw ? `\n\n(${raw})` : "";
            this.#showInfoDialog(this.#t("updateErrorTitle"), this.#t("updateErrorDetail") + extra, "error");
        });

        this.#setupComplete = true;
        return true;
    }

    /**
     * Triggers a manual update check, showing the informational dialog when the
     * current build cannot update itself.
     */
    checkForUpdates(): void {
        const updater = this.#autoUpdater;
        if (!this.#supported || !this.#isPackaged || !updater) {
            this.#showInfoDialog(this.#t("updateUnavailableTitle"), this.#t("updateUnavailableDetail"));
            return;
        }

        updater.checkForUpdates().catch(() => {
            // The "error" event displays the appropriate message.
        });
    }
}
