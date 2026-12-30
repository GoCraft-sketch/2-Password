"use strict";

/**
 * Application menu builder.
 *
 * Builds the localized menu template from the active I18nService and installs
 * it through Electron's Menu. Menu commands are delegated through callbacks so
 * the builder stays independent from window/update implementation details.
 */

import type { Menu, MenuItemConstructorOptions } from "electron";
import type { TextTranslator } from "../types/shared/facades.js";

export type MenuTranslator = TextTranslator;

export interface MenuLike {
    buildFromTemplate(template: MenuItemConstructorOptions[]): Menu;
    setApplicationMenu(menu: Menu | null): void;
}

export interface MenuBuilderOptions {
    Menu: MenuLike;
    i18n: MenuTranslator;
    appTitle: string;
    isMac?: boolean;
    isDev: boolean;
    updatesSupported: boolean;
    isPackaged: boolean;
    onAbout: () => void;
    onCheckUpdates: () => void;
    onGenerate: () => void;
    onCopyPassword: () => void;
    onSettings: () => void;
    onCopySelection: () => void;
}

export class MenuBuilder {
    #Menu: MenuLike;
    #i18n: MenuTranslator;
    #appTitle: string;
    #isMac: boolean;
    #isDev: boolean;
    #updatesSupported: boolean;
    #isPackaged: boolean;
    #onAbout: () => void;
    #onCheckUpdates: () => void;
    #onGenerate: () => void;
    #onCopyPassword: () => void;
    #onSettings: () => void;
    #onCopySelection: () => void;

    constructor(options: MenuBuilderOptions) {
        this.#Menu = options.Menu;
        this.#i18n = options.i18n;
        this.#appTitle = options.appTitle;
        this.#isMac = options.isMac !== undefined ? options.isMac : process.platform === "darwin";
        this.#isDev = options.isDev;
        this.#updatesSupported = options.updatesSupported;
        this.#isPackaged = options.isPackaged;
        this.#onAbout = options.onAbout;
        this.#onCheckUpdates = options.onCheckUpdates;
        this.#onGenerate = options.onGenerate;
        this.#onCopyPassword = options.onCopyPassword;
        this.#onSettings = options.onSettings;
        this.#onCopySelection = options.onCopySelection;
    }

    /**
     * Returns the localized template without touching Electron's global Menu.
     */
    buildTemplate(): MenuItemConstructorOptions[] {
        const t = (key: string): string => this.#i18n.t(key);
        const isMac = this.#isMac;
        const isDev = this.#isDev;
        const updatesSupported = this.#updatesSupported;
        const isPackaged = this.#isPackaged;

        const template: MenuItemConstructorOptions[] = [];

        if (isMac) {
            template.push({
                label: this.#appTitle,
                submenu: [
                    { label: t("menuAppAbout"), click: this.#onAbout },
                    { type: "separator" },
                    {
                        label: updatesSupported ? t("menuCheckUpdates") : t("menuUpdatesUnavailable"),
                        enabled: updatesSupported,
                        click: this.#onCheckUpdates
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
                        click: this.#onGenerate
                    },
                    {
                        label: t("menuCopyPassword"),
                        accelerator: "CmdOrCtrl+Shift+C",
                        click: this.#onCopyPassword
                    },
                    {
                        label: t("menuSettings"),
                        accelerator: "CmdOrCtrl+,",
                        click: this.#onSettings
                    },
                    ...(!isMac && !updatesSupported
                        ? [{ type: "separator" as const }, { label: t("menuUpdatesUnavailable"), enabled: false }]
                        : []),
                    { type: "separator" },
                    isMac ? { role: "close", label: t("menuCloseWindow") } : { role: "quit", label: t("menuQuit") }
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
                    {
                        label: t("menuCopy"),
                        click: this.#onCopySelection
                    },
                    { role: "paste", label: t("menuPaste"), accelerator: "CmdOrCtrl+V" },
                    { role: "selectAll", label: t("menuSelectAll"), accelerator: "CmdOrCtrl+A" }
                ]
            },
            {
                label: t("menuView"),
                submenu: [
                    ...(isDev
                        ? [
                              { role: "reload" as const, label: t("menuReload") },
                              { role: "toggleDevTools" as const, label: t("menuDevTools") },
                              { type: "separator" as const }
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
                    ...(isMac ? [{ role: "zoom" as const, label: t("menuZoom") }] : []),
                    { role: "close", label: t("menuClose") }
                ]
            },
            ...(!isMac
                ? [
                      {
                          label: t("menuHelp"),
                          submenu: [
                              { label: t("menuAbout"), click: this.#onAbout },
                              {
                                  label: updatesSupported ? t("menuCheckUpdates") : t("menuUpdatesUnavailable"),
                                  enabled: updatesSupported && isPackaged,
                                  click: this.#onCheckUpdates
                              }
                          ]
                      }
                  ]
                : [])
        );

        return template;
    }

    /**
     * Builds and installs the application menu.
     */
    build(): Menu {
        const menu = this.#Menu.buildFromTemplate(this.buildTemplate());
        this.#Menu.setApplicationMenu(menu);
        return menu;
    }
}
