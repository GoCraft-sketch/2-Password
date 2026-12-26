"use strict";

const { contextBridge, ipcRenderer } = require("electron");

/**
 * @typedef {import("./types/shared/ipc").PasswordGeneratorBridge} PasswordGeneratorBridge
 * @typedef {import("./types/shared/ipc").IpcEventChannel} IpcEventChannel
 * @typedef {import("./types/shared/settings").SettingsPatch} SettingsPatch
 * @typedef {import("./types/shared/settings").UserSettings} UserSettings
 */

/**
 * Secure, minimal bridge between the renderer and the main process.
 * No Node or Electron modules are exposed directly to the page.
 *
 * @param {IpcEventChannel} channel
 * @param {(() => void) | null | undefined} callback
 * @returns {() => void}
 */
function subscribe(channel, callback) {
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
         * @param {string} text
         * @param {number} [clearAfterMs] automatically clear the clipboard after this delay if it still holds the same text (0 = no clear)
         * @returns {Promise<boolean>}
         */
        copyText(text, clearAfterMs) {
            return ipcRenderer.invoke("clipboard:write-text", text, clearAfterMs);
        },

        /**
         * Notification from the main process that the clipboard was cleared automatically.
         * @param {() => void} callback
         * @returns {() => void}
         */
        onClipboardCleared(callback) {
            return subscribe("clipboard:cleared", callback);
        },

        /**
         * Listen for the "generate a new password" command from the application menu.
         * @param {() => void} callback
         * @returns {() => void}
         */
        onGenerate(callback) {
            return subscribe("menu:generate", callback);
        },

        /**
         * Listen for the "copy password" command from the application menu.
         * @param {() => void} callback
         * @returns {() => void}
         */
        onCopy(callback) {
            return subscribe("menu:copy", callback);
        },

        /**
         * Listen for the "settings" command from the application menu.
         * @param {() => void} callback
         * @returns {() => void}
         */
        onSettings(callback) {
            return subscribe("menu:settings", callback);
        },

        /**
         * Load locally saved settings.
         * @returns {Promise<UserSettings>}
         */
        loadSettings() {
            return ipcRenderer.invoke("settings:load");
        },

        /**
         * Save settings changes locally (the full sanitized object is returned).
         * @param {SettingsPatch} patch
         * @returns {Promise<UserSettings>}
         */
        saveSettings(patch) {
            return ipcRenderer.invoke("settings:save", patch && typeof patch === "object" ? patch : {});
        }
    })
);
