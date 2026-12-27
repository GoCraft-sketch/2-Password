"use strict";

/**
 * Electron IPC controller.
 *
 * Registers the complete renderer-to-main IPC surface in one place and checks
 * the authorized sender before every handler executes. Clipboard writes and
 * settings persistence are delegated to the application services.
 */

/**
 * @typedef {import("electron").IpcMainInvokeEvent} IpcMainInvokeEvent
 * @typedef {import("electron").IpcMain} IpcMainLike
 * @typedef {import("../types/shared/settings").UserSettings} UserSettings
 * @typedef {{
 *     copyText(text: unknown, clearAfterMs?: unknown): Promise<boolean>
 * }} ClipboardServiceLike
 * @typedef {{
 *     get(): UserSettings,
 *     set(patch: unknown, options?: { immediate?: boolean }): UserSettings
 * }} SettingsRepositoryLike
 * @typedef {{
 *     ipcMain: IpcMainLike,
 *     isAuthorizedSender: (event: IpcMainInvokeEvent) => boolean,
 *     clipboardService?: ClipboardServiceLike | null,
 *     settingsRepository?: SettingsRepositoryLike | null,
 *     onSettingsSaved?: (settings: UserSettings) => void
 * }} IpcControllerOptions
 */

class IpcController {
    /** @type {IpcMainLike} */
    #ipcMain;
    /** @type {(event: IpcMainInvokeEvent) => boolean} */
    #isAuthorizedSender;
    /** @type {ClipboardServiceLike | null} */
    #clipboardService;
    /** @type {SettingsRepositoryLike | null} */
    #settingsRepository;
    /** @type {(settings: UserSettings) => void} */
    #onSettingsSaved;

    /** @param {IpcControllerOptions} options */
    constructor(options) {
        this.#ipcMain = options.ipcMain;
        this.#isAuthorizedSender = options.isAuthorizedSender;
        this.#clipboardService = options.clipboardService || null;
        this.#settingsRepository = options.settingsRepository || null;
        this.#onSettingsSaved = options.onSettingsSaved || (() => {});
    }

    /** @returns {ClipboardServiceLike} */
    #requireClipboardService() {
        if (!this.#clipboardService) {
            throw new Error("Clipboard service is not initialized");
        }
        return this.#clipboardService;
    }

    /** @returns {SettingsRepositoryLike} */
    #requireSettingsRepository() {
        if (!this.#settingsRepository) {
            throw new Error("Settings store is not initialized");
        }
        return this.#settingsRepository;
    }

    /**
     * Registers the three authorized invoke handlers. Every handler rejects
     * events that do not originate from the main window's webContents.
     *
     * @returns {void}
     */
    register() {
        const ipcMain = this.#ipcMain;
        const isAuthorizedSender = this.#isAuthorizedSender;

        ipcMain.handle("clipboard:write-text", async (event, text, clearAfterMs) => {
            if (!isAuthorizedSender(event)) {
                throw new Error("Unauthorized IPC sender");
            }
            return this.#requireClipboardService().copyText(text, clearAfterMs);
        });

        ipcMain.handle("settings:load", (event) => {
            if (!isAuthorizedSender(event)) {
                throw new Error("Unauthorized IPC sender");
            }
            return this.#requireSettingsRepository().get();
        });

        ipcMain.handle("settings:save", (event, patch) => {
            if (!isAuthorizedSender(event)) {
                throw new Error("Unauthorized IPC sender");
            }
            const next = this.#requireSettingsRepository().set(patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {});
            this.#onSettingsSaved(next);
            return next;
        });
    }
}

module.exports = {
    IpcController
};
