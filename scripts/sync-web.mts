#!/usr/bin/env node
/**
 * Generates the web app (PWA) inside website/app from the shared src files,
 * so two hand-maintained copies of the same code are not needed.
 *
 * Usage: node scripts/sync-web.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SHARED_FILES = ["core.js", "clipboard-policy.js", "i18n.js", "wordlist.js", "renderer.js", "web.js", "sw.js", "styles.css"];
export const SHARED_DIRS = ["core", "flags"];

/** TypeScript sources, source maps, and other build-only files never ship to the PWA. */
export function isSharedRuntimeFile(name: string): boolean {
    return !/\.(?:ts|mts|cts|map)$/i.test(name) && !name.startsWith(".");
}

const DESKTOP_CSP =
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
const WEB_CSP =
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

export const WEB_INDEX_MARKERS = {
    webCsp: WEB_CSP,
    hasManifest: '<link rel="manifest" href="manifest.webmanifest">',
    hasWebScript: '<script src="web.js" defer></script>',
    hasWebHeader: '<header class="web-header">',
    hasWebFooter: '<footer class="web-footer"'
};

/** Builds website/app/index.html content from src/index.html without writing to disk. */
export function buildWebIndex(root: string): string {
    const srcDir = path.join(root, "src");
    let html = fs.readFileSync(path.join(srcDir, "index.html"), "utf8");

    if (!html.includes(DESKTOP_CSP)) {
        throw new Error("Desktop CSP line was not found in src/index.html");
    }
    html = html.replace(DESKTOP_CSP, WEB_CSP);

    const headExtras = `
    <title>2 Password — Password Generator &amp; Strength Checker</title>
    <meta name="description" content="2 Password — a multilingual password generator and strength checker that runs offline in your browser on Windows, macOS, Linux, and Chrome OS.">
    <meta name="theme-color" content="#1e3a5f">
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-title" content="2 Password">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <link rel="manifest" href="manifest.webmanifest">
    <link rel="icon" type="image/png" href="icon-192.png">
    <link rel="apple-touch-icon" href="apple-touch-icon.png">`;

    // Replace the existing title tag with the web-specific head tags.
    html = html.replace(/\s*<title>[^<]*<\/title>/, headExtras);

    html = html.replace(/(<script src="renderer\.js" defer><\/script>)/, '$1\n    <script src="web.js" defer></script>');

    const webHeader = `
<header class="web-header">
    <a class="web-back" href="../index.html">
        <span class="web-back-arrow" aria-hidden="true">→</span>
        <span data-i18n="webBack">Download page</span>
    </a>
    <div class="web-header-actions">
        <span class="web-tag" data-i18n="webTag">Web version</span>
        <button type="button" class="web-install" id="installBtn" hidden data-i18n="installBtn">⬇ Install app</button>
    </div>
</header>
`;

    html = html.replace(/<body>\s*/, "<body>\n" + webHeader);

    const webFooter = `
<footer class="web-footer" data-i18n="webFooter">2 Password — Works in your browser on Windows, macOS, Linux and Chrome OS, and can be installed as an offline standalone app.</footer>
`;

    html = html.replace(/\s*<\/body>/, webFooter + "\n</body>");

    return html;
}

/** Copies the shared files and generates index.html inside website/app. */
export function syncWeb(root: string): { appDir: string; files: number } {
    const srcDir = path.join(root, "src");
    const appDir = path.join(root, "website", "app");

    fs.mkdirSync(appDir, { recursive: true });
    let fileCount = 0;
    for (const name of SHARED_FILES) {
        fs.copyFileSync(path.join(srcDir, name), path.join(appDir, name));
        fileCount++;
    }
    for (const dir of SHARED_DIRS) {
        const from = path.join(srcDir, dir);
        const to = path.join(appDir, dir);
        fs.rmSync(to, { recursive: true, force: true });
        fs.mkdirSync(to, { recursive: true });
        for (const entry of fs.readdirSync(from)) {
            if (!isSharedRuntimeFile(entry)) continue;
            const stat = fs.statSync(path.join(from, entry));
            if (!stat.isFile()) continue;
            fs.copyFileSync(path.join(from, entry), path.join(to, entry));
            fileCount++;
        }
    }
    fs.writeFileSync(path.join(appDir, "index.html"), buildWebIndex(root), "utf8");

    return { appDir, files: fileCount + 1 };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const { appDir, files } = syncWeb(root);
    console.log(`Synced ${files} files → ${path.relative(root, appDir)}`);
}
