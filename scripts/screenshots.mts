#!/usr/bin/env node
/**
 * Captures fresh English screenshots using headless Chrome/Edge over CDP:
 *   - website/app/screenshot-wide.png         (1280x720)  -> PWA manifest
 *   - website/app/screenshot-mobile.png       (720x1280)  -> PWA manifest
 *   - website/app-screenshot.png              (760x600)   -> interface image on the landing page
 *   - docs/screenshot.png                     (760x600)   -> English application screenshot for the README
 *   - docs/screenshots/passphrase-mode.png    (760x600)   -> gallery: Diceware passphrase generation
 *   - docs/screenshots/language-menu.png      (760x600)   -> gallery: globe language dropdown
 *   - docs/screenshots/settings-dark.png      (760x600)   -> gallery: settings panel in dark theme
 *   - docs/screenshots/website-landing.png    (1280x800)  -> gallery: English landing page hero
 *   - docs/screenshots/website-features.png   (1280x800)  -> gallery: landing page features section
 *   - docs/screenshots/website-checksums.png  (1280x800)  -> gallery: checksum table section
 *
 * Requirements: Chrome/Chromium/Edge installed in a standard location.
 * Usage: node scripts/screenshots.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const websiteDir = path.resolve(root, "website");

const CHROME_CANDIDATES = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
];

const chromePath = CHROME_CANDIDATES.find((candidate) => fs.existsSync(candidate));
if (!chromePath) {
    console.error("Chrome/Chromium/Edge not found in a standard installation location.");
    process.exit(1);
}

const MIME: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon"
};

function startServer(): Promise<http.Server> {
    return new Promise((resolve) => {
        const server = http.createServer((request, response) => {
            let decodedUrl: string;
            try {
                decodedUrl = decodeURIComponent((request.url || "/").split("?")[0]);
            } catch {
                response.writeHead(400);
                response.end("bad request");
                return;
            }
            if (decodedUrl.includes("\0")) {
                response.writeHead(400);
                response.end("bad request");
                return;
            }

            const relativePath = decodedUrl.replace(/^[/\\]+/, "") || "index.html";
            const requestedPath = path.resolve(websiteDir, relativePath);
            if (!requestedPath.startsWith(websiteDir + path.sep)) {
                response.writeHead(403);
                response.end();
                return;
            }

            let filePath = requestedPath;
            if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
                filePath = path.join(filePath, "index.html");
                if (!filePath.startsWith(websiteDir + path.sep)) {
                    response.writeHead(403);
                    response.end();
                    return;
                }
            }
            if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
                response.writeHead(404);
                response.end("not found");
                return;
            }
            response.writeHead(200, { "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
            fs.createReadStream(filePath).pipe(response);
        });
        server.listen(0, "127.0.0.1", () => resolve(server));
    });
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface PendingRequest {
    resolve: (value: unknown) => void;
    reject: (reason?: unknown) => void;
}

type Listener = (params: unknown) => void;

class CDP {
    ws: WebSocket;
    nextId: number;
    pending: Map<number, PendingRequest>;
    listeners: Map<string, Listener[]>;

    constructor(wsUrl: string) {
        this.ws = new WebSocket(wsUrl);
        this.nextId = 1;
        this.pending = new Map();
        this.listeners = new Map();
        this.ws.addEventListener("message", (event) => {
            const message = JSON.parse(event.data as string);
            if (message.id && this.pending.has(message.id)) {
                const { resolve, reject } = this.pending.get(message.id) as PendingRequest;
                this.pending.delete(message.id);
                if (message.error) reject(new Error(JSON.stringify(message.error)));
                else resolve(message.result);
            } else if (message.method && this.listeners.has(message.method)) {
                for (const listener of this.listeners.get(message.method) as Listener[]) listener(message.params);
            }
        });
    }

    open(): Promise<void> {
        return new Promise((resolve, reject) => {
            this.ws.addEventListener("open", () => resolve(), { once: true });
            this.ws.addEventListener("error", () => reject(new Error("CDP WebSocket error")), { once: true });
        });
    }

    send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            const id = this.nextId++;
            this.pending.set(id, { resolve: (value) => resolve(value as T), reject });
            this.ws.send(JSON.stringify({ id, method, params }));
        });
    }

    once(method: string, timeoutMs = 15000): Promise<unknown> {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${method}`)), timeoutMs);
            const listener: Listener = (params) => {
                clearTimeout(timer);
                const list = this.listeners.get(method) || [];
                this.listeners.set(
                    method,
                    list.filter((item) => item !== listener)
                );
                resolve(params);
            };
            this.listeners.set(method, [...(this.listeners.get(method) || []), listener]);
        });
    }

    close(): void {
        try {
            this.ws.close();
        } catch {
            /* ignore */
        }
    }
}

interface PageTarget {
    type?: string;
    webSocketDebuggerUrl?: string;
}

async function waitForTarget(port: number, timeoutMs = 20000): Promise<PageTarget> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const list = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as PageTarget[];
            const page = list.find((target) => target.type === "page");
            if (page) return page;
        } catch {
            /* starting */
        }
        await sleep(200);
    }
    throw new Error("Timed out waiting for the browser page target");
}

interface CaptureOptions {
    url: string;
    width: number;
    height: number;
    output: string;
    hideWebChrome?: boolean;
    language?: string | null;
    settings?: Record<string, unknown> | null;
    prepare?: string | null;
    waitMs?: number;
}

async function capture(cdp: CDP, baseUrl: string, options: CaptureOptions): Promise<void> {
    const { url, width, height, output, hideWebChrome = false, language = null, settings = null, prepare = null, waitMs = 500 } = options;
    await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    const loaded = cdp.once("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: baseUrl + url });
    await loaded;
    // The web app stores its settings in localStorage; apply the requested settings
    // (language, theme, mode, ...) and reload so published screenshots show the English UI.
    const storedSettings = settings || (language ? { language } : null);
    if (storedSettings) {
        await cdp.send("Runtime.evaluate", {
            expression: `localStorage.setItem("twoPasswordSettings", ${JSON.stringify(JSON.stringify(storedSettings))})`
        });
        const reloaded = cdp.once("Page.loadEventFired");
        await cdp.send("Page.reload");
        await reloaded;
    }
    await cdp.send("Runtime.evaluate", { expression: "document.fonts && document.fonts.ready", awaitPromise: true });
    if (hideWebChrome) {
        await cdp.send("Runtime.evaluate", {
            expression: `(() => {
                // CSP blocks inline <style>, so hide elements through CSSOM properties directly.
                document.querySelectorAll('.web-header, .web-footer').forEach((el) => {
                    el.style.setProperty('display', 'none', 'important');
                });
                document.body.style.setProperty('padding', '16px', 'important');
            })()`
        });
    }
    if (prepare) {
        await cdp.send("Runtime.evaluate", {
            expression: `(async () => { ${prepare} })()`,
            awaitPromise: true
        });
    }
    await sleep(waitMs);
    const shot = await cdp.send<{ data: string }>("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
        captureBeyondViewport: false
    });
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, Buffer.from(shot.data, "base64"));
    console.log(`Captured ${path.relative(root, output)} (${width}x${height})`);
}

async function main(): Promise<void> {
    const server = await startServer();
    const address = server.address();
    const sitePort = address && typeof address === "object" ? address.port : 0;
    const cdpPort = Number(process.env.SHOT_CDP_PORT || 9435);
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "twopassword-shots-"));

    const chrome = spawn(
        chromePath as string,
        [
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--no-first-run",
            "--no-default-browser-check",
            `--remote-debugging-port=${cdpPort}`,
            `--user-data-dir=${profileDir}`,
            "about:blank"
        ],
        { stdio: "ignore" }
    );

    let cdp: CDP | null = null;
    try {
        const target = await waitForTarget(cdpPort);
        cdp = new CDP(target.webSocketDebuggerUrl as string);
        await cdp.open();
        await cdp.send("Page.enable");
        await cdp.send("Runtime.enable");

        const baseUrl = `http://127.0.0.1:${sitePort}`;
        const appDir = path.join(websiteDir, "app");
        const docsDir = path.join(root, "docs");
        const galleryDir = path.join(docsDir, "screenshots");
        const generatePassword = `document.getElementById("generateBtn").click();`;

        await capture(cdp, baseUrl, {
            url: "/app/index.html",
            width: 1280,
            height: 720,
            output: path.join(appDir, "screenshot-wide.png"),
            language: "en"
        });
        await capture(cdp, baseUrl, {
            url: "/app/index.html",
            width: 720,
            height: 1280,
            output: path.join(appDir, "screenshot-mobile.png"),
            language: "en"
        });
        await capture(cdp, baseUrl, {
            url: "/app/index.html",
            width: 760,
            height: 600,
            output: path.join(websiteDir, "app-screenshot.png"),
            hideWebChrome: true,
            language: "en",
            prepare: generatePassword
        });

        // README and documentation gallery (all English UI).
        await capture(cdp, baseUrl, {
            url: "/app/index.html",
            width: 760,
            height: 600,
            output: path.join(docsDir, "screenshot.png"),
            hideWebChrome: true,
            language: "en",
            prepare: generatePassword
        });
        await capture(cdp, baseUrl, {
            url: "/app/index.html",
            width: 760,
            height: 600,
            output: path.join(galleryDir, "passphrase-mode.png"),
            hideWebChrome: true,
            settings: { language: "en", mode: "passphrase", wordCount: 5, separator: "-" },
            prepare: `document.getElementById("generateBtn").click();`
        });
        await capture(cdp, baseUrl, {
            url: "/app/index.html",
            width: 760,
            height: 600,
            output: path.join(galleryDir, "language-menu.png"),
            hideWebChrome: true,
            language: "en",
            prepare: `document.getElementById("generateBtn").click(); document.getElementById("langToggle").click();`
        });
        await capture(cdp, baseUrl, {
            url: "/app/index.html",
            width: 760,
            height: 600,
            output: path.join(galleryDir, "settings-dark.png"),
            hideWebChrome: true,
            settings: { language: "en", theme: "dark" },
            prepare: `document.getElementById("generateBtn").click();
                document.getElementById("settingsBtn").click();
                document.documentElement.style.scrollBehavior = "auto";
                document.getElementById("settingsPanel").scrollIntoView({ block: "end" });`
        });
        await capture(cdp, baseUrl, {
            url: "/index.html",
            width: 1280,
            height: 800,
            output: path.join(galleryDir, "website-landing.png")
        });
        await capture(cdp, baseUrl, {
            url: "/index.html",
            width: 1280,
            height: 800,
            output: path.join(galleryDir, "website-features.png"),
            prepare: `document.documentElement.style.scrollBehavior = "auto";
                document.getElementById("features").scrollIntoView({ block: "start" });`
        });
        await capture(cdp, baseUrl, {
            url: "/index.html",
            width: 1280,
            height: 800,
            output: path.join(galleryDir, "website-checksums.png"),
            prepare: `document.documentElement.style.scrollBehavior = "auto";
                document.getElementById("checksums").scrollIntoView({ block: "start" });`
        });
    } finally {
        if (cdp) cdp.close();
        try {
            chrome.kill();
        } catch {
            /* ignore */
        }
        server.close();
        await sleep(400);
        try {
            fs.rmSync(profileDir, { recursive: true, force: true });
        } catch {
            /* ignore */
        }
    }
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
