"use strict";

import { contextBridge, ipcRenderer } from "electron";
import type { IpcEventChannel, PasswordGeneratorBridge } from "./types/shared/ipc.js";
import type { SettingsPatch, UserSettings } from "./types/shared/settings.js";

/**
 * Secure, minimal bridge between the renderer and the main process.
 * No Node or Electron modules are exposed directly to the page.
 */
function subscribe(channel: IpcEventChannel, callback: (() => void) | null | undefined): () => void {
    if (typeof callback !== "function") {
        return () => {};
    }
    const listener = () => callback();
    ipcRenderer.on(channel, listener);
    return () => {
        ipcRenderer.removeListener(channel, listener);
    };
}

contextBridge.exposeInMainWorld(
    "passwordGenerator",
    Object.freeze({
        /**
         * Copy text to the system clipboard through the main process.
         * clearAfterMs automatically clears the clipboard after this delay if it still holds the same text (0 = no clear).
         */
        copyText(text: string, clearAfterMs?: number): Promise<boolean> {
            return ipcRenderer.invoke("clipboard:write-text", text, clearAfterMs);
        },

        /**
         * Notification from the main process that the clipboard was cleared automatically.
         */
        onClipboardCleared(callback: () => void): () => void {
            return subscribe("clipboard:cleared", callback);
        },

        /**
         * Listen for the "generate a new password" command from the application menu.
         */
        onGenerate(callback: () => void): () => void {
            return subscribe("menu:generate", callback);
        },

        /**
         * Listen for the "copy password" command from the application menu.
         */
        onCopy(callback: () => void): () => void {
            return subscribe("menu:copy", callback);
        },

        /**
         * Listen for the "settings" command from the application menu.
         */
        onSettings(callback: () => void): () => void {
            return subscribe("menu:settings", callback);
        },

        /**
         * Load locally saved settings.
         */
        loadSettings(): Promise<UserSettings> {
            return ipcRenderer.invoke("settings:load");
        },

        /**
         * Save settings changes locally (the full sanitized object is returned).
         */
        saveSettings(patch: SettingsPatch): Promise<UserSettings> {
            return ipcRenderer.invoke("settings:save", patch && typeof patch === "object" ? patch : {});
        }
    } satisfies PasswordGeneratorBridge)
);
