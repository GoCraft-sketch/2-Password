import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");

const builder = read("electron-builder.yml");
const mainJs = read("main.js");
const windowManagerJs = read("electron", "window-manager.js");
const ipcControllerJs = read("electron", "ipc-controller.js");
const preloadJs = read("preload.js");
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

test("packaged builds ignore --dev and strip remote debugging switches", () => {
    assert.match(mainJs, /const isDev = !app\.isPackaged && process\.argv\.includes\("--dev"\);/);
    assert.match(
        mainJs,
        /if \(app\.isPackaged\) \{\s*app\.commandLine\.removeSwitch\("remote-debugging-port"\);\s*app\.commandLine\.removeSwitch\("remote-debugging-pipe"\);\s*\}/
    );
    // The remote-debugging switches must be removed before app.whenReady().
    assert.ok(mainJs.indexOf('removeSwitch("remote-debugging-port")') < mainJs.indexOf("app.whenReady()"));
});

test("renderer BrowserWindow uses the hardened webPreferences baseline", () => {
    // The sandbox switch stays at the top of the main-process entry point, before app.whenReady().
    assert.match(mainJs, /app\.enableSandbox\(\)/);
    assert.ok(mainJs.indexOf("app.enableSandbox()") < mainJs.indexOf("app.whenReady()"));

    // The BrowserWindow options live in electron/window-manager.js (PR-M4 module extraction).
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
        assert.match(windowManagerJs, setting, `electron/window-manager.js must keep ${setting}`);
    }
    for (const [name, source] of [
        ["main.js", mainJs],
        ["electron/window-manager.js", windowManagerJs]
    ]) {
        assert.doesNotMatch(
            source,
            /nodeIntegration:\s*true|webSecurity:\s*false|contextIsolation:\s*false|sandbox:\s*false/,
            `${name} must not weaken the webPreferences baseline`
        );
        assert.doesNotMatch(source, /webPreferences[\s\S]{0,900}enableRemoteModule/, `${name} must not re-enable remote module`);
    }
    // main.js must not construct its own BrowserWindow outside WindowManager.
    assert.doesNotMatch(mainJs, /new BrowserWindow\(/);
});

test("navigation, popups, webviews and DevTools shortcuts are denied by default", () => {
    assert.match(mainJs, /contents\.on\("will-navigate"/);
    assert.match(mainJs, /contents\.on\("will-frame-navigate"/);
    assert.match(mainJs, /contents\.on\("will-redirect"/);
    assert.match(mainJs, /contents\.setWindowOpenHandler\(\(\) => \(\{ action: "deny" \}\)\)/);
    assert.match(mainJs, /contents\.on\("will-attach-webview"/);
    assert.match(mainJs, /contents\.on\("before-input-event"/);
    assert.match(mainJs, /key === "f12"/);
    assert.match(mainJs, /isDev \|\| input\.type !== "keyDown"/);
});

test("session permissions are denied and renderer network requests are blocked", () => {
    assert.match(mainJs, /setPermissionRequestHandler\(\(_webContents, _permission, callback\) => \{\s*callback\(false\);/);
    assert.match(mainJs, /setPermissionCheckHandler\(\(\) => false\)/);
    assert.match(mainJs, /setDevicePermissionHandler\(\(\) => false\)/);

    const requestHandler = /setPermissionCheckHandler[\s\S]*?webRequest\.onBeforeRequest\(\(details, callback\) => \{([\s\S]*?)\n    \}\);/;
    const block = requestHandler.exec(mainJs);
    assert.ok(block, "onBeforeRequest handler must exist after the permission handlers");
    assert.match(block[1], /details\.url\.startsWith\("file:\/\/"\)/);
    assert.match(block[1], /details\.url\.startsWith\("devtools:\/\/"\)/);
    assert.match(block[1], /details\.url\.startsWith\("data:"\)/);
    assert.match(block[1], /callback\(\{ cancel: !allowed \}\)/);
    assert.doesNotMatch(block[1], /https?:|wss?:|ftp:/, "renderer requests must not allow remote schemes");
});

test("every IPC handler validates the sender and the preload exposes a minimal frozen API", () => {
    // Handlers live in electron/ipc-controller.js (PR-M4 module extraction); main.js only wires the controller.
    const handlerCount = (ipcControllerJs.match(/ipcMain\.handle\(/g) || []).length;
    assert.equal(handlerCount, 3);
    assert.equal((ipcControllerJs.match(/if \(!isAuthorizedSender\(event\)\)/g) || []).length, handlerCount);
    assert.equal((mainJs.match(/ipcMain\.handle\(/g) || []).length, 0, "main.js must not register IPC handlers directly");
    assert.match(ipcControllerJs, /ipcMain\.handle\("clipboard:write-text"/);
    assert.match(ipcControllerJs, /ipcMain\.handle\("settings:load"/);
    assert.match(ipcControllerJs, /ipcMain\.handle\("settings:save"/);
    // The authorization predicate is defined in main.js and bound to the main window's webContents.
    assert.match(mainJs, /event\.sender === mainWindow\.webContents/);
    assert.match(mainJs, /isAuthorizedSender/);
    assert.match(mainJs, /new IpcController\(\{[\s\S]*?isAuthorizedSender,[\s\S]*?\}\);/);

    assert.match(preloadJs, /contextBridge\.exposeInMainWorld\(\s*"passwordGenerator",\s*Object\.freeze\(\{/);
    const invokes = [...preloadJs.matchAll(/ipcRenderer\.invoke\("([^"]+)"/g)].map((match) => match[1]).sort();
    assert.deepEqual(invokes, ["clipboard:write-text", "settings:load", "settings:save"]);

    const subscriptions = [...preloadJs.matchAll(/subscribe\("([^"]+)"/g)].map((match) => match[1]).sort();
    assert.deepEqual(subscriptions, ["clipboard:cleared", "menu:copy", "menu:generate", "menu:settings"]);

    // No raw ipcRenderer, shell, fs or require() is exposed to the page.
    assert.doesNotMatch(preloadJs, /exposeInMainWorld\([^)]*ipcRenderer/);
    assert.doesNotMatch(preloadJs, /exposeInMainWorld\([^)]*require/);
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
