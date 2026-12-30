import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { buildWebIndex, isSharedRuntimeFile, SHARED_FILES, SHARED_DIRS, WEB_INDEX_MARKERS } from "../scripts/sync-web.mjs";
import { buildDownloadPage } from "../scripts/make-download-page.mjs";
import { syncSizeLabels } from "../scripts/assemble-site.mjs";
import { formatSize } from "../scripts/checksums.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appDir = path.join(root, "website", "app");
const downloadsDir = path.join(root, "website", "downloads");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const indexHtml = fs.readFileSync(path.join(root, "website", "index.html"), "utf8");
const downloadHtml = fs.readFileSync(path.join(root, "website", "download.html"), "utf8");

interface ManifestShortcut {
    name: string;
    url: string;
    icons?: Array<{ src: string }>;
}

interface WebManifest {
    id: string;
    start_url: string;
    scope: string;
    lang: string;
    dir: string;
    display_override: string[];
    icons: Array<{ src: string; sizes: string }>;
    screenshots: Array<{ src: string; sizes: string; form_factor: string }>;
    shortcuts: ManifestShortcut[];
}

interface DownloadMeta {
    files: Array<{ name: string; size: string; sha256: string }>;
}

function pngSize(filePath: string) {
    const buffer = fs.readFileSync(filePath);
    assert.equal(buffer.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `${filePath} is not a PNG`);
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function listDownloadBinaries() {
    if (!fs.existsSync(downloadsDir)) return [];
    return fs
        .readdirSync(downloadsDir)
        .filter((name) => !["SHA256SUMS.txt", "SHA256SUMS.txt.asc", "downloads.json", ".gitkeep"].includes(name));
}

test("package version is 1.2.0 and shown on both landing pages", () => {
    assert.equal(pkg.version, "1.2.0");
    assert.match(pkg.devDependencies.electron, /^\d+\.\d+\.\d+$/);
    assert.match(pkg.devDependencies["electron-builder"], /^\d+\.\d+\.\d+$/);
    assert.match(pkg.dependencies["electron-updater"], /^\d+\.\d+\.\d+$/);
    for (const html of [indexHtml, downloadHtml]) {
        assert.match(html, /Version 1\.2\.0/);
        assert.doesNotMatch(html, /Version 1\.1\.0/);
        assert.doesNotMatch(html, /Version 1\.0\.0/);
        assert.ok(html.includes(`2 Password 1.2.0`), "meta description must mention version 1.2.0");
    }
});

test("desktop and web sources share the exact same core files", () => {
    for (const name of SHARED_FILES) {
        const src = fs.readFileSync(path.join(root, "src", name));
        const web = fs.readFileSync(path.join(appDir, name));
        assert.ok(src.equals(web), `${name} in website/app is out of sync with src/ — run npm run sync:web`);
    }
    for (const dir of SHARED_DIRS) {
        const srcFiles = fs
            .readdirSync(path.join(root, "src", dir))
            .filter(isSharedRuntimeFile)
            .sort();
        const webFiles = fs.readdirSync(path.join(appDir, dir)).sort();
        assert.deepEqual(webFiles, srcFiles, `${dir}/ in website/app is out of sync with src/ — run npm run sync:web`);
        for (const name of srcFiles) {
            const src = fs.readFileSync(path.join(root, "src", dir, name));
            const web = fs.readFileSync(path.join(appDir, dir, name));
            assert.ok(src.equals(web), `${dir}/${name} in website/app is out of sync with src/ — run npm run sync:web`);
        }
    }

    const i18n = fs.readFileSync(path.join(root, "src", "i18n.js"), "utf8");
    const languageEntries = [
        ...i18n.matchAll(/\{\s*code:\s*"([^"]+)",\s*label:\s*"([^"]+)",\s*flag:\s*"(flags\/[a-z]+\.svg)",\s*rtl:\s*(true|false)\s*\}/g)
    ];
    assert.equal(languageEntries.length, 10, "expected exactly 10 language definitions");
    for (const [, code, label, flag, rtl] of languageEntries) {
        assert.ok(label.length > 0, `empty native label for ${code}`);
        assert.ok(fs.existsSync(path.join(root, "src", flag)), `missing flag for ${code}: ${flag}`);
        assert.equal(rtl === "true", code === "ar" || code === "ar-TN", `unexpected direction for ${code}`);
    }
    for (const name of fs.readdirSync(path.join(root, "src", "flags"))) {
        if (name.endsWith(".svg")) {
            const svg = fs.readFileSync(path.join(root, "src", "flags", name), "utf8");
            assert.match(svg, /<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, `${name} is not a valid SVG`);
        }
    }
});

test("website/app/index.html matches the generator output (PWA shell)", () => {
    const generated = buildWebIndex(root);
    assert.equal(fs.readFileSync(path.join(appDir, "index.html"), "utf8"), generated);

    for (const marker of Object.values(WEB_INDEX_MARKERS)) {
        assert.ok(generated.includes(marker), `missing marker: ${marker}`);
    }
    assert.doesNotMatch(generated, /connect-src 'none'/);
    assert.match(generated, /<script src="wordlist\.js" defer><\/script>/);
    assert.match(generated, /<script src="core\.js" defer><\/script>/);
    assert.match(generated, /<script src="clipboard-policy\.js" defer><\/script>/);
    assert.match(generated, /<script src="i18n\.js" defer><\/script>/);
    assert.match(generated, /<script src="web\.js" defer><\/script>/);
});

test("PWA manifest is complete and every referenced file exists", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(appDir, "manifest.webmanifest"), "utf8")) as WebManifest;
    assert.equal(manifest.id, "./");
    assert.equal(manifest.start_url, "./index.html");
    assert.equal(manifest.scope, "./");
    assert.equal(manifest.lang, "en");
    assert.equal(manifest.dir, "ltr");
    assert.ok(Array.isArray(manifest.display_override) && manifest.display_override.includes("standalone"));

    for (const icon of manifest.icons) {
        const iconPath = path.join(appDir, icon.src);
        assert.ok(fs.existsSync(iconPath), `missing icon ${icon.src}`);
        const [w, h] = icon.sizes.split("x").map(Number);
        assert.deepEqual(pngSize(iconPath), { width: w, height: h });
    }

    assert.equal(manifest.screenshots.length, 2);
    const formFactors = new Set();
    for (const shot of manifest.screenshots) {
        const shotPath = path.join(appDir, shot.src);
        assert.ok(fs.existsSync(shotPath), `missing screenshot ${shot.src}`);
        const [w, h] = shot.sizes.split("x").map(Number);
        assert.deepEqual(pngSize(shotPath), { width: w, height: h });
        assert.ok(["wide", "narrow"].includes(shot.form_factor));
        formFactors.add(shot.form_factor);
    }
    assert.deepEqual([...formFactors].sort(), ["narrow", "wide"]);

    assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 2);
    const modes = manifest.shortcuts.map((shortcut) => {
        const url = new URL(shortcut.url, "https://example.invalid/app/");
        assert.equal(url.pathname.endsWith("/index.html"), true);
        assert.ok(shortcut.name && shortcut.url);
        for (const icon of shortcut.icons || []) {
            assert.ok(fs.existsSync(path.join(appDir, icon.src)));
        }
        return url.searchParams.get("mode");
    });
    assert.deepEqual(modes.sort(), ["passphrase", "password"]);
});

test("service worker cache shell lists existing files and new shared modules", () => {
    const sw = fs.readFileSync(path.join(appDir, "sw.js"), "utf8");
    assert.match(sw, /twopassword-web-v5/);
    const shellMatch = sw.match(/(?:var|const|let) APP_SHELL = \[([\s\S]*?)\];/);
    assert.ok(shellMatch, "APP_SHELL array not found");
    const entries = [...shellMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    for (const required of [
        "./index.html",
        "./core/constants.js",
        "./core/secure-random.js",
        "./core/charset-policy.js",
        "./core/entropy-calculator.js",
        "./core/password-generator.js",
        "./core/passphrase-generator.js",
        "./core/strength-estimator.js",
        "./core.js",
        "./clipboard-policy.js",
        "./i18n.js",
        "./wordlist.js",
        "./renderer.js",
        "./web.js",
        "./manifest.webmanifest"
    ]) {
        assert.ok(entries.includes(required), `APP_SHELL is missing ${required}`);
    }
    // Core modules must be cached before the core.js facade that composes them.
    assert.ok(entries.indexOf("./core/constants.js") < entries.indexOf("./core.js"));
    assert.ok(entries.indexOf("./core/strength-estimator.js") < entries.indexOf("./core.js"));
    // Only successful same-origin responses are cached; offline fallback is for navigations only.
    assert.match(sw, /response\.type !== "basic"/);
    assert.match(sw, /event\.request\.mode !== "navigate"/);
    assert.match(sw, /Response\.error\(\)/);
    for (const entry of entries) {
        if (entry === "./") continue;
        const file = entry.replace(/^\.\//, "");
        assert.ok(fs.existsSync(path.join(appDir, file)), `APP_SHELL references missing file ${entry}`);
    }
});

test("website/download.html is a full replica of index.html with direct Windows links", () => {
    const generated = buildDownloadPage(indexHtml);
    assert.ok(generated.total > 0);
    assert.equal(downloadHtml, generated.html);
    assert.ok(indexHtml.includes("downloads/2%20Password%20Setup.exe"));
    assert.ok(downloadHtml.includes("downloads/2%20Password.exe"));
    assert.ok(indexHtml.includes("downloads/2%20Password%20Setup.exe"));
    assert.ok(!downloadHtml.includes("downloads/2%20Password%20Setup.exe"));
    // About the same size: the only difference is the replaced filename
    assert.ok(Math.abs(indexHtml.length - downloadHtml.length) < 1000);
});

test("landing pages contain the checksum section markers and feature copy", () => {
    for (const html of [indexHtml, downloadHtml]) {
        assert.ok(html.includes("<!-- CHECKSUMS:START -->"));
        assert.ok(html.includes("<!-- CHECKSUMS:END -->"));
        assert.ok(html.includes("downloads/SHA256SUMS.txt"));
    }
    for (const phrase of ["passphrase", "Diceware", "SHA-256", "clipboard", "Batch generation"]) {
        assert.ok(indexHtml.includes(phrase), `index.html is missing feature copy: ${phrase}`);
    }
});

test("uninstall FAQ documents accurate removal steps for every install method", () => {
    const needles = [
        "How do I uninstall the app later?",
        "Settings → Apps",
        "Programs and Features",
        "delete the portable EXE or the extracted ZIP folder",
        "sudo apt remove 2-password-desktop",
        "flatpak uninstall com.abdo.twopassword",
        "chrome://apps",
        "edge://apps",
        "settings.json",
        "~/Library/Application Support/2 Password"
    ];
    for (const [pageName, html] of [
        ["index.html", indexHtml],
        ["download.html", downloadHtml]
    ]) {
        for (const needle of needles) {
            assert.ok(html.includes(needle), `${pageName} uninstall FAQ is missing: ${needle}`);
        }
        for (const stale of [
            'Uninstall from Settings → Apps → <bdi dir="ltr">2 Password</bdi> → Uninstall',
            "The web app can be removed from your browser settings → Apps."
        ]) {
            assert.ok(!html.includes(stale), `${pageName} still has stale uninstall copy: ${stale}`);
        }
    }
});

test("landing pages show the current download sizes and the installer/download icon update", () => {
    const meta = JSON.parse(fs.readFileSync(path.join(downloadsDir, "downloads.json"), "utf8")) as DownloadMeta;
    const size = (name: string) => {
        const entry = meta.files.find((file) => file.name === name);
        assert.ok(entry, `downloads.json is missing ${name}`);
        return entry.size;
    };
    const modern = size("2 Password Setup.exe");
    assert.equal(size("2 Password.exe"), modern);
    const expected = [
        `• ${modern}`,
        `2-Password-Portable.exe • ${size("2-Password-Portable.exe")}`,
        `2-Password-Portable.zip • ${size("2-Password-Portable.zip")}`,
        `General package • ${size("2-Password-Linux-x64.tar.gz")}`
    ];
    for (const html of [indexHtml, downloadHtml]) {
        assert.ok(html.includes('href="downloads/2-Password-Portable.zip"'), "missing modern Windows ZIP download link");
        assert.ok(!html.includes('href="downloads/2-Password-Legacy'), "retired Legacy download link must be absent");
        assert.ok(!html.includes("2-Password-Legacy"), "retired Legacy download file must be absent from landing pages");
        assert.ok(html.includes("Can I download the app as a"), "missing ZIP download FAQ");
        assert.ok(!html.includes("__ZIP_"), "landing page still contains a ZIP size placeholder");
        for (const needle of expected) {
            assert.ok(html.includes(needle), `landing page is missing current size text: ${needle}`);
        }
        for (const stale of ["108 MB", "98 MB", "61 MB", "113 MB"]) {
            assert.ok(!html.includes(stale), `landing page still shows a stale download size: ${stale}`);
        }
        // New update banner + FAQ about the installer/download icon
        assert.ok(html.includes("New download files"));
        assert.ok(html.includes("NSIS"));
        assert.ok(html.includes("download history and download bubbles"));
        assert.ok(html.includes("logo appear in the installer and download UI"));
    }
    assert.ok(indexHtml.includes(`2 Password Setup.exe • ${modern}`));
    assert.ok(downloadHtml.includes(`2 Password.exe • ${modern}`));
});

test("deploy-time size labels follow the rebuilt artifacts on both landing pages", () => {
    // Sizes observed on the live Pages build, which rebuilds artifacts from main
    // and can differ from the tagged v1.2.0 Release assets checked into downloads.json.
    const RAW_FILES: Array<[string, number]> = [
        ["2 Password Setup.exe", 114823099],
        ["2 Password.exe", 114823099],
        ["2-Password-Portable.exe", 104304445],
        ["2-Password-Portable.zip", 151487097],
        ["2-Password-Linux-amd64.deb", 100629540],
        ["2-Password-Linux-x86_64.AppImage", 99974297],
        ["2-Password-Linux-x86_64.rpm", 89583777],
        ["2-Password-Linux-x64.pkg.tar.xz", 92576280],
        ["2-Password-Linux-x64.tar.gz", 119136877]
    ];
    const files = RAW_FILES.map(([name, bytes]) => ({ name, bytes, size: formatSize(bytes), sha256: "" }));
    const sizeOf = (name: string): string => {
        const file = files.find((entry) => entry.name === name);
        assert.ok(file, `missing test download entry: ${name}`);
        return file.size;
    };
    const setup = sizeOf("2 Password Setup.exe");
    const portable = sizeOf("2-Password-Portable.exe");
    const arch = sizeOf("2-Password-Linux-x64.pkg.tar.xz");
    assert.equal(setup, "110 MB");
    assert.equal(arch, "88 MB");

    for (const [pageName, html] of [
        ["index.html", indexHtml],
        ["download.html", downloadHtml]
    ]) {
        const synced = syncSizeLabels(html, files);
        const setupName = pageName === "download.html" ? "2 Password.exe" : "2 Password Setup.exe";
        for (const needle of [
            `${setupName} • ${setup}`,
            `2-Password-Portable.exe • ${portable}`,
            `Arch Linux • ${arch}`,
            `General package • ${sizeOf("2-Password-Linux-x64.tar.gz")}`,
            `<strong id="cardSize" dir="ltr">${setup}</strong>`,
            `Direct download • ${setup}`,
            `The installer is about <bdi dir="ltr">${setup}</bdi>, the portable build about <bdi dir="ltr">${portable}</bdi>`,
            `heroSub: "${setupName} • ${setup}"`,
            `cardSize: "${setup}"`,
            `cardBtnSub: "Direct download • ${setup}"`,
            `ctaSub: "${setupName} • ${setup}"`
        ]) {
            assert.ok(synced.includes(needle), `${pageName}: size label was not refreshed: ${needle}`);
        }
        for (const stale of ["• 109 MB", ">109 MB</strong>", 'about <bdi dir="ltr">109 MB</bdi>', '"109 MB"', "Arch Linux • 89 MB"]) {
            assert.ok(!synced.includes(stale), `${pageName}: stale size label survived the refresh: ${stale}`);
        }
        assert.equal(syncSizeLabels(synced, files), synced, `${pageName}: size refresh must be idempotent`);
        assert.equal(syncSizeLabels(html, []), html, `${pageName}: empty file list must leave the page unchanged`);
    }
});

test("WinGet manifests match the published installer URL and SHA-256 checksum", () => {
    const meta = JSON.parse(fs.readFileSync(path.join(downloadsDir, "downloads.json"), "utf8")) as DownloadMeta;
    const setup = meta.files.find((file) => file.name === "2 Password Setup.exe");
    assert.ok(setup, "downloads.json is missing 2 Password Setup.exe");
    const sums = fs.readFileSync(path.join(downloadsDir, "SHA256SUMS.txt"), "utf8");
    assert.ok(
        sums.split(/\r?\n/).includes(`${setup.sha256}  2 Password Setup.exe`),
        "SHA256SUMS.txt does not contain the published installer checksum"
    );

    const manifestDir = path.join(root, "winget-manifests", "manifests", "a", "Abdo", "TwoPassword", pkg.version);
    const installerYaml = fs.readFileSync(path.join(manifestDir, "Abdo.TwoPassword.installer.yaml"), "utf8");
    const url = installerYaml.match(/^\s*InstallerUrl:\s*(\S+)\s*$/m);
    const sha = installerYaml.match(/^\s*InstallerSha256:\s*([0-9A-Fa-f]{64})\s*$/m);
    assert.ok(url, "InstallerUrl missing from WinGet installer manifest");
    assert.ok(sha, "InstallerSha256 missing from WinGet installer manifest");
    assert.equal(
        url[1],
        `https://github.com/GoCraft-sketch/2-Password/releases/download/v${pkg.version}/2-Password-Setup-${pkg.version}.exe`
    );
    assert.equal(sha[1].toUpperCase(), setup.sha256);

    const versionYaml = fs.readFileSync(path.join(manifestDir, "Abdo.TwoPassword.yaml"), "utf8");
    assert.ok(versionYaml.split(/\r?\n/).includes(`PackageVersion: ${pkg.version}`), "WinGet version manifest does not match package.json");
});

test("every referenced local asset and download link in the landing pages exists", (t) => {
    const hasDownloads = listDownloadBinaries().length > 0;
    if (!hasDownloads) {
        return t.skip("download binaries are not present locally (gitignored; supplied by CI build or npm run assemble:site)");
    }

    for (const [pageName, html] of [
        ["index.html", indexHtml],
        ["download.html", downloadHtml]
    ]) {
        const hrefs = new Set([...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]));
        for (const href of hrefs) {
            if (/^(https?:|#|mailto:|data:)/.test(href)) continue;
            if (href.startsWith("app/")) {
                const target = href.slice("app/".length).split(/[?#]/)[0];
                assert.ok(fs.existsSync(path.join(appDir, target)), `${pageName}: missing app asset ${href}`);
                continue;
            }
            const decoded = decodeURIComponent(href.split(/[?#]/)[0]);
            assert.ok(fs.existsSync(path.join(root, "website", decoded)), `${pageName}: broken local link ${href}`);
        }
    }
});

test("SHA256SUMS.txt and downloads.json match the files in website/downloads", async (t) => {
    const binaries = listDownloadBinaries();
    if (binaries.length === 0) {
        return t.skip("no download binaries present locally");
    }

    const sumsPath = path.join(downloadsDir, "SHA256SUMS.txt");
    assert.ok(fs.existsSync(sumsPath), "SHA256SUMS.txt is missing — run npm run checksums");
    const lines = fs.readFileSync(sumsPath, "utf8").trim().split(/\r?\n/);
    const sums = new Map();
    for (const line of lines) {
        const match = line.match(/^([0-9A-F]{64})  (.+)$/);
        assert.ok(match, `malformed SHA256SUMS line: ${line}`);
        sums.set(match[2], match[1]);
    }
    assert.deepEqual([...sums.keys()].sort(), [...binaries].sort());

    for (const name of binaries) {
        const data = fs.readFileSync(path.join(downloadsDir, name));
        const digest = crypto.createHash("sha256").update(data).digest("hex").toUpperCase();
        assert.equal(sums.get(name), digest, `hash mismatch for ${name}`);
    }

    const meta = JSON.parse(fs.readFileSync(path.join(downloadsDir, "downloads.json"), "utf8"));
    assert.equal(meta.files.length, binaries.length);

    // The checksum table on both pages must contain all current checksums
    for (const html of [indexHtml, downloadHtml]) {
        for (const [name, digest] of sums) {
            assert.ok(html.includes(digest), `checksum table is missing ${name}`);
        }
    }
});
