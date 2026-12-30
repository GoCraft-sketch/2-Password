import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts: string[]) => fs.readFileSync(path.join(root, ...parts), "utf8");

const builder = read("electron-builder.yml");
const mainSource = read("main.ts");
const windowManagerSource = read("electron", "window-manager.ts");
const ipcControllerSource = read("electron", "ipc-controller.ts");
const preloadSource = read("preload.ts");
const indexHtml = read("src", "index.html");
const webIndexHtml = read("website", "app", "index.html");

function fuseBlock() {
    const match = /^electronFuses:\n((?:  [^\n]*\n)+)/m.exec(builder);
    assert.ok(match, "electron-builder.yml must declare electronFuses");
    return match[1];
}

test("packaged Electron runtime flips security fuses on", () => {
    assert.match(builder, /^asar: true$/m);
    const fuses = fuseBlock();
    for (const [key, expected] of Object.entries({
        runAsNode: "false",
        enableCookieEncryption: "true",
        enableNodeOptionsEnvironmentVariable: "false",
        enableNodeCliInspectArguments: "false",
        enableEmbeddedAsarIntegrityValidation: "true",
        onlyLoadAppFromAsar: "true",
        loadBrowserProcessSpecificV8Snapshot: "false"
    })) {
        assert.match(fuses, new RegExp(`^  ${key}: ${expected}$`, "m"), `fuse ${key} must be ${expected}`);
    }
});

test("packaged builds ignore --dev and strip remote debugging and inspector switches", () => {
    assert.match(mainSource, /const isDev = !app\.isPackaged && process\.argv\.includes\("--dev"\);/);
    assert.match(
        mainSource,
        /if \(app\.isPackaged\) \{\s*app\.commandLine\.removeSwitch\("remote-debugging-port"\);\s*app\.commandLine\.removeSwitch\("remote-debugging-pipe"\);\s*app\.commandLine\.removeSwitch\("inspect"\);\s*app\.commandLine\.removeSwitch\("inspect-brk"\);\s*\}/
    );
    // The debugging switches must be removed before app.whenReady().
    assert.ok(mainSource.indexOf('removeSwitch("remote-debugging-port")') < mainSource.indexOf("app.whenReady()"));
    assert.ok(mainSource.indexOf('removeSwitch("inspect")') < mainSource.indexOf("app.whenReady()"));
    assert.ok(mainSource.indexOf('removeSwitch("inspect-brk")') < mainSource.indexOf("app.whenReady()"));
});

test("renderer BrowserWindow uses the hardened webPreferences baseline", () => {
    // The sandbox switch stays at the top of the main-process entry point, before app.whenReady().
    assert.match(mainSource, /app\.enableSandbox\(\)/);
    assert.ok(mainSource.indexOf("app.enableSandbox()") < mainSource.indexOf("app.whenReady()"));

    // The BrowserWindow options live in electron/window-manager.ts (PR-M4 module extraction).
    for (const setting of [
        /contextIsolation:\s*true/,
        /nodeIntegration:\s*false/,
        /nodeIntegrationInWorker:\s*false/,
        /nodeIntegrationInSubFrames:\s*false/,
        /sandbox:\s*true/,
        /webSecurity:\s*true/,
        /allowRunningInsecureContent:\s*false/,
        /webviewTag:\s*false/,
        /navigateOnDragDrop:\s*false/,
        /safeDialogs:\s*true/,
        /enableWebSQL:\s*false/,
        /spellcheck:\s*false/,
        /devTools:\s*isDev/
    ]) {
        assert.match(windowManagerSource, setting, `electron/window-manager.ts must keep ${setting}`);
    }
    for (const [name, source] of [
        ["main.ts", mainSource],
        ["electron/window-manager.ts", windowManagerSource]
    ]) {
        assert.doesNotMatch(
            source,
            /nodeIntegration:\s*true|webSecurity:\s*false|contextIsolation:\s*false|sandbox:\s*false/,
            `${name} must not weaken the webPreferences baseline`
        );
        assert.doesNotMatch(source, /webPreferences[\s\S]{0,900}enableRemoteModule/, `${name} must not re-enable remote module`);
    }
    // main.ts must not construct its own BrowserWindow outside WindowManager.
    assert.doesNotMatch(mainSource, /new BrowserWindow\(/);
});

test("navigation, popups, webviews and DevTools shortcuts are denied by default", () => {
    assert.match(mainSource, /contents\.on\("will-navigate"/);
    assert.match(mainSource, /contents\.on\("will-frame-navigate"/);
    assert.match(mainSource, /contents\.on\("will-redirect"/);
    assert.match(mainSource, /contents\.setWindowOpenHandler\(\(\) => \(\{ action: "deny" \}\)\)/);
    assert.match(mainSource, /contents\.on\("will-attach-webview"/);
    assert.match(mainSource, /contents\.on\("before-input-event"/);
    assert.match(mainSource, /key === "f12"/);
    assert.match(mainSource, /isDev \|\| input\.type !== "keyDown"/);
});

test("session permissions are denied and renderer network requests are blocked", () => {
    assert.match(mainSource, /setPermissionRequestHandler\(\(_webContents, _permission, callback\) => \{\s*callback\(false\);/);
    assert.match(mainSource, /setPermissionCheckHandler\(\(\) => false\)/);
    assert.match(mainSource, /setDevicePermissionHandler\(\(\) => false\)/);

    const requestHandler = /setPermissionCheckHandler[\s\S]*?webRequest\.onBeforeRequest\(\(details, callback\) => \{([\s\S]*?)\n    \}\);/;
    const block = requestHandler.exec(mainSource);
    assert.ok(block, "onBeforeRequest handler must exist after the permission handlers");
    assert.match(block[1], /details\.url\.startsWith\("file:\/\/"\) && isAllowedLocalFileUrl\(details\.url\)/);
    assert.match(block[1], /isDev && details\.url\.startsWith\("devtools:\/\/"\)/);
    assert.match(block[1], /details\.url\.startsWith\("data:"\)/);
    assert.match(block[1], /callback\(\{ cancel: !allowed \}\)/);
    assert.doesNotMatch(block[1], /https?:|wss?:|ftp:/, "renderer requests must not allow remote schemes");

    // file:// requests are restricted to the application directory via a resolved path check.
    assert.match(mainSource, /const APP_ROOT_PATH = path\.resolve\(__dirname\);/);
    const resolver = /function isAllowedLocalFileUrl\(url: string\): boolean \{([\s\S]*?)\n\}/.exec(mainSource);
    assert.ok(resolver, "isAllowedLocalFileUrl helper must exist");
    assert.match(resolver[1], /parsed\.protocol !== "file:"/);
    assert.match(resolver[1], /fileURLToPath\(parsed\)/);
    assert.match(resolver[1], /path\.resolve\(fileURLToPath\(parsed\)\)/);
    assert.match(resolver[1], /candidate === root \|\| candidate\.startsWith\(root \+ path\.sep\)/);
    assert.match(resolver[1], /target === APP_ROOT_PATH \|\| target\.startsWith\(APP_ROOT_PATH \+ path\.sep\)/);

    // A pending clipboard clear timer is released during shutdown.
    assert.match(mainSource, /clipboardService\.dispose\(\)/);
});

test("every IPC handler validates the sender and the preload exposes a minimal frozen API", () => {
    // Handlers live in electron/ipc-controller.ts (PR-M4 module extraction); main.ts only wires the controller.
    const handlerCount = (ipcControllerSource.match(/ipcMain\.handle\(/g) || []).length;
    assert.equal(handlerCount, 3);
    assert.equal((ipcControllerSource.match(/if \(!isAuthorizedSender\(event\)\)/g) || []).length, handlerCount);
    assert.equal((mainSource.match(/ipcMain\.handle\(/g) || []).length, 0, "main.ts must not register IPC handlers directly");
    assert.match(ipcControllerSource, /ipcMain\.handle\("clipboard:write-text"/);
    assert.match(ipcControllerSource, /ipcMain\.handle\("settings:load"/);
    assert.match(ipcControllerSource, /ipcMain\.handle\("settings:save"/);
    // The authorization predicate is defined in main.ts and bound to the main window's webContents.
    assert.match(mainSource, /event\.sender === mainWindow\.webContents/);
    assert.match(mainSource, /isAuthorizedSender/);
    assert.match(mainSource, /new IpcController\(\{[\s\S]*?isAuthorizedSender,[\s\S]*?\}\);/);

    assert.match(preloadSource, /contextBridge\.exposeInMainWorld\(\s*"passwordGenerator",\s*Object\.freeze\(\{/);
    const invokes = [...preloadSource.matchAll(/ipcRenderer\.invoke\("([^"]+)"/g)].map((match) => match[1]).sort();
    assert.deepEqual(invokes, ["clipboard:write-text", "settings:load", "settings:save"]);

    const subscriptions = [...preloadSource.matchAll(/subscribe\("([^"]+)"/g)].map((match) => match[1]).sort();
    assert.deepEqual(subscriptions, ["clipboard:cleared", "menu:copy", "menu:generate", "menu:settings"]);

    // No raw ipcRenderer, shell, fs or require() is exposed to the page.
    assert.doesNotMatch(preloadSource, /exposeInMainWorld\([^)]*ipcRenderer/);
    assert.doesNotMatch(preloadSource, /exposeInMainWorld\([^)]*require/);
});

test("desktop and web HTML keep a strict CSP and bounded strength-check input", () => {
    for (const [name, html] of [
        ["src/index.html", indexHtml],
        ["website/app/index.html", webIndexHtml]
    ]) {
        const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html);
        assert.ok(csp, `${name}: CSP meta tag is required`);
        for (const directive of [
            "default-src",
            "script-src 'self'",
            "object-src 'none'",
            "base-uri 'none'",
            "form-action 'none'",
            "connect-src"
        ]) {
            assert.ok(csp[1].includes(directive), `${name}: CSP must include "${directive}"`);
        }
        assert.doesNotMatch(csp[1], /unsafe-inline|unsafe-eval|\*/, `${name}: CSP must not allow unsafe sources`);
        assert.match(html, /id="checkInput"[^>]*maxlength="1024"/, `${name}: checkInput must stay length-bounded`);
    }
    assert.match(indexHtml, /connect-src 'none'/);
});
