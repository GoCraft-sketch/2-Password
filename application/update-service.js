"use strict";

/**
 * Application-layer update service.
 *
 * Wraps `electron-updater` behind an injected updater loader and dialog
 * callbacks. No network request is made during construction or setup; checks
 * only run when the user explicitly requests them from the menu.
 */

/**
 * @typedef {import("electron").MessageBoxOptions["type"]} MessageBoxType
 * @typedef {{
 *     t(key: string, vars?: Record<string, string | number>): string
 * }} Translator
 */

function defaultLoadUpdater() {
    return require("electron-updater").autoUpdater;
}

/**
 * @typedef {ReturnType<typeof defaultLoadUpdater>} AutoUpdater
 */

class UpdateService {
    /** @type {boolean} */
    #supported;
    /** @type {boolean} */
    #isPackaged;
    /** @type {Translator} */
    #i18n;
    /** @type {string} */
    #appVersion;
    /** @type {(message: string, detail?: string, type?: MessageBoxType) => void} */
    #showInfoDialog;
    /** @type {(message: string, detail: string, buttons: string[], cancelId: number) => Promise<number>} */
    #showChoiceDialog;
    /** @type {() => AutoUpdater} */
    #loadUpdater;
    /** @type {(callback: () => void) => void} */
    #setImmediateFn;
    /** @type {Pick<Console, "error">} */
    #logger;
    /** @type {AutoUpdater | null} */
    #autoUpdater = null;

    /**
     * @param {{
     *     supported?: boolean,
     *     isPackaged?: boolean,
     *     i18n: Translator,
     *     appVersion: string,
     *     showInfoDialog: (message: string, detail?: string, type?: MessageBoxType) => void,
     *     showChoiceDialog: (message: string, detail: string, buttons: string[], cancelId: number) => Promise<number>,
     *     loadUpdater?: () => AutoUpdater,
     *     setImmediateFn?: (callback: () => void) => void,
     *     logger?: Pick<Console, "error">
     * }} options
     */
    constructor(options) {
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

    /** @returns {AutoUpdater | null} */
    get autoUpdater() {
        return this.#autoUpdater;
    }

    /**
     * @param {string} key
     * @param {Record<string, string | number>} [vars]
     * @returns {string}
     */
    #t(key, vars) {
        return this.#i18n.t(key, vars);
    }

    /**
     * Initializes electron-updater and registers its event handlers. Returns
     * false when updates are disabled or the updater module cannot be loaded.
     *
     * @returns {boolean}
     */
    setup() {
        if (!this.#supported) return false;

        let updater;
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

        updater.on("update-available", async (info) => {
            const version = (info && info.version) || "";
            const choice = await this.#showChoiceDialog(
                this.#t("updateAvailableTitle"),
                this.#t("updateAvailableDetail", { version }),
                [this.#t("updateDownload"), this.#t("updateLater")],
                1
            );
            const activeUpdater = this.#autoUpdater;
            if (choice === 0 && activeUpdater) {
                activeUpdater.downloadUpdate().catch(() => {});
            }
        });

        updater.on("update-downloaded", async (info) => {
            const version = (info && info.version) || "";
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
        });

        updater.on("error", (error) => {
            const extra = error && error.message ? `\n\n(${String(error.message).slice(0, 240)})` : "";
            this.#showInfoDialog(this.#t("updateErrorTitle"), this.#t("updateErrorDetail") + extra, "error");
        });

        return true;
    }

    /**
     * Triggers a manual update check, showing the informational dialog when the
     * current build cannot update itself.
     *
     * @returns {void}
     */
    checkForUpdates() {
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

module.exports = {
    UpdateService
};
