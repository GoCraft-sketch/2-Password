"use strict";

/**
 * Application menu builder.
 *
 * Builds the localized menu template from the active I18nService and installs
 * it through Electron's Menu. Menu commands are delegated through callbacks so
 * the builder stays independent from window/update implementation details.
 */

/**
 * @typedef {import("electron").MenuItemConstructorOptions} MenuItemConstructorOptions
 * @typedef {{
 *     t(key: string, vars?: Record<string, string | number>): string
 * }} Translator
 * @typedef {{
 *     buildFromTemplate(template: MenuItemConstructorOptions[]): import("electron").Menu,
 *     setApplicationMenu(menu: import("electron").Menu | null): void
 * }} MenuLike
 * @typedef {{
 *     Menu: MenuLike,
 *     i18n: Translator,
 *     appTitle: string,
 *     isMac?: boolean,
 *     isDev: boolean,
 *     updatesSupported: boolean,
 *     isPackaged: boolean,
 *     onAbout: () => void,
 *     onCheckUpdates: () => void,
 *     onGenerate: () => void,
 *     onCopyPassword: () => void,
 *     onSettings: () => void,
 *     onCopySelection: () => void
 * }} MenuBuilderOptions
 */

class MenuBuilder {
    /** @type {MenuLike} */
    #Menu;
    /** @type {Translator} */
    #i18n;
    /** @type {string} */
    #appTitle;
    /** @type {boolean} */
    #isMac;
    /** @type {boolean} */
    #isDev;
    /** @type {boolean} */
    #updatesSupported;
    /** @type {boolean} */
    #isPackaged;
    /** @type {() => void} */
    #onAbout;
    /** @type {() => void} */
    #onCheckUpdates;
    /** @type {() => void} */
    #onGenerate;
    /** @type {() => void} */
    #onCopyPassword;
    /** @type {() => void} */
    #onSettings;
    /** @type {() => void} */
    #onCopySelection;

    /** @param {MenuBuilderOptions} options */
    constructor(options) {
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
     *
     * @returns {MenuItemConstructorOptions[]}
     */
    buildTemplate() {
        /** @param {string} key */
        const t = (key) => this.#i18n.t(key);
        const isMac = this.#isMac;
        const isDev = this.#isDev;
        const updatesSupported = this.#updatesSupported;
        const isPackaged = this.#isPackaged;

        /** @type {MenuItemConstructorOptions[]} */
        const template = [];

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
                submenu: /** @type {MenuItemConstructorOptions[]} */ ([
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
                    ...(!isMac && !updatesSupported ? [{ type: "separator" }, { label: t("menuUpdatesUnavailable"), enabled: false }] : []),
                    { type: "separator" },
                    isMac ? { role: "close", label: t("menuCloseWindow") } : { role: "quit", label: t("menuQuit") }
                ])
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
                submenu: /** @type {MenuItemConstructorOptions[]} */ ([
                    ...(isDev
                        ? [
                              { role: "reload", label: t("menuReload") },
                              { role: "toggleDevTools", label: t("menuDevTools") },
                              { type: "separator" }
                          ]
                        : []),
                    { role: "resetZoom", label: t("menuActualSize") },
                    { role: "zoomIn", label: t("menuZoomIn") },
                    { role: "zoomOut", label: t("menuZoomOut") },
                    { type: "separator" },
                    { role: "togglefullscreen", label: t("menuFullscreen") }
                ])
            },
            {
                label: t("menuWindow"),
                submenu: /** @type {MenuItemConstructorOptions[]} */ ([
                    { role: "minimize", label: t("menuMinimize") },
                    ...(isMac ? [{ role: "zoom", label: t("menuZoom") }] : []),
                    { role: "close", label: t("menuClose") }
                ])
            },
            ...(!isMac
                ? /** @type {MenuItemConstructorOptions[]} */ ([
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
                  ])
                : [])
        );

        return template;
    }

    /**
     * Builds and installs the application menu.
     *
     * @returns {import("electron").Menu}
     */
    build() {
        const menu = this.#Menu.buildFromTemplate(this.buildTemplate());
        this.#Menu.setApplicationMenu(menu);
        return menu;
    }
}

module.exports = {
    MenuBuilder
};
