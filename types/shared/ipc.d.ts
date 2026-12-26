/**
 * Shared IPC contract between the Electron main process, the preload bridge,
 * and the renderer. Type-only: no runtime code is imported from this file.
 */

import type { SettingsPatch, UserSettings } from "./settings";

export type IpcInvokeChannel = "clipboard:write-text" | "settings:load" | "settings:save";
export type IpcEventChannel = "clipboard:cleared" | "menu:generate" | "menu:copy" | "menu:settings";
export type IpcChannel = IpcInvokeChannel | IpcEventChannel;

/** Request/response contracts for renderer -> main `ipcRenderer.invoke` calls. */
export interface IpcInvokeContract {
    "clipboard:write-text": { args: [text: string, clearAfterMs?: number]; result: boolean };
    "settings:load": { args: []; result: UserSettings };
    "settings:save": { args: [patch: SettingsPatch]; result: UserSettings };
}

/** Payload-less main -> renderer notifications. */
export interface IpcEventContract {
    "clipboard:cleared": [];
    "menu:generate": [];
    "menu:copy": [];
    "menu:settings": [];
}

export type IpcInvokeArgs<C extends IpcInvokeChannel> = IpcInvokeContract[C]["args"];
export type IpcInvokeResult<C extends IpcInvokeChannel> = IpcInvokeContract[C]["result"];
export type IpcEventPayload<C extends IpcEventChannel> = IpcEventContract[C];

export type Unsubscribe = () => void;

/**
 * The frozen API exposed by `preload.js` on `window.passwordGenerator`.
 */
export interface PasswordGeneratorBridge {
    copyText(text: string, clearAfterMs?: number): Promise<boolean>;
    onClipboardCleared(callback: () => void): Unsubscribe;
    onGenerate(callback: () => void): Unsubscribe;
    onCopy(callback: () => void): Unsubscribe;
    onSettings(callback: () => void): Unsubscribe;
    loadSettings(): Promise<UserSettings>;
    saveSettings(patch: SettingsPatch): Promise<UserSettings>;
}
