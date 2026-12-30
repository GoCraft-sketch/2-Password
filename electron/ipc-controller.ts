"use strict";

/**
 * Electron IPC controller.
 *
 * Registers the complete renderer-to-main IPC surface in one place and checks
 * the authorized sender before every handler executes. Clipboard writes and
 * settings persistence are delegated to the application services.
 */

import type { IpcMain, IpcMainInvokeEvent } from "electron";
import type { UserSettings } from "../types/shared/settings.js";

export interface ClipboardServiceLike {
    copyText(text: unknown, clearAfterMs?: unknown): Promise<boolean>;
}

export interface SettingsRepositoryLike {
    get(): UserSettings;
    set(patch: unknown, options?: { immediate?: boolean }): UserSettings;
}

export interface IpcControllerOptions {
    ipcMain: IpcMain;
    isAuthorizedSender: (event: IpcMainInvokeEvent) => boolean;
    clipboardService?: ClipboardServiceLike | null;
    settingsRepository?: SettingsRepositoryLike | null;
    onSettingsSaved?: (settings: UserSettings) => void;
}

export class IpcController {
    #ipcMain: IpcMain;
    #isAuthorizedSender: (event: IpcMainInvokeEvent) => boolean;
    #clipboardService: ClipboardServiceLike | null;
    #settingsRepository: SettingsRepositoryLike | null;
    #onSettingsSaved: (settings: UserSettings) => void;
    #registered = false;

    constructor(options: IpcControllerOptions) {
        this.#ipcMain = options.ipcMain;
        this.#isAuthorizedSender = options.isAuthorizedSender;
        this.#clipboardService = options.clipboardService || null;
        this.#settingsRepository = options.settingsRepository || null;
        this.#onSettingsSaved = options.onSettingsSaved || (() => {});
    }

    #requireClipboardService(): ClipboardServiceLike {
        if (!this.#clipboardService) {
            throw new Error("Clipboard service is not initialized");
        }
        return this.#clipboardService;
    }

    #requireSettingsRepository(): SettingsRepositoryLike {
        if (!this.#settingsRepository) {
            throw new Error("Settings store is not initialized");
        }
        return this.#settingsRepository;
    }

    /**
     * Registers the three authorized invoke handlers. Every handler rejects
     * events that do not originate from the main window's webContents.
     * Calling register() more than once is a no-op so channels are never
     * registered twice.
     */
    register(): void {
        if (this.#registered) return;
        const ipcMain = this.#ipcMain;
        const isAuthorizedSender = this.#isAuthorizedSender;

        ipcMain.handle("clipboard:write-text", async (event, text: unknown, clearAfterMs?: unknown) => {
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

        ipcMain.handle("settings:save", (event, patch: unknown) => {
            if (!isAuthorizedSender(event)) {
                throw new Error("Unauthorized IPC sender");
            }
            const next = this.#requireSettingsRepository().set(patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {});
            this.#onSettingsSaved(next);
            return next;
        });
        this.#registered = true;
    }
}
