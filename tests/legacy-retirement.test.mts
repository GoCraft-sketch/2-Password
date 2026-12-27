import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts: string[]) => fs.readFileSync(path.join(root, ...parts), "utf8");
const pkg = JSON.parse(read("package.json"));

const workflowsDir = path.join(root, ".github", "workflows");
const workflowFiles = fs.readdirSync(workflowsDir).filter((name) => /\.ya?ml$/.test(name));
const workflows = Object.fromEntries(workflowFiles.map((name) => [name, fs.readFileSync(path.join(workflowsDir, name), "utf8")]));
const mainSource = read("main.ts");
const i18nSource = read("src", "i18n.ts");
const i18nJs = read("src", "i18n.js");
const webI18nJs = read("website", "app", "i18n.js");
const legacyConfig = read("electron-builder.legacy.yml");
const assembleSite = read("scripts", "assemble-site.mts") + "\n" + read("build", "site-assembler.mts");
const portableZips = read("scripts", "make-portable-zips.mts") + "\n" + read("build", "portable-zip-builder.mts");
const indexHtml = read("website", "index.html");
const downloadHtml = read("website", "download.html");
const downloads = JSON.parse(read("website", "downloads", "downloads.json"));
const sums = read("website", "downloads", "SHA256SUMS.txt");
const readme = read("README.md");
const security = read("SECURITY.md");
const websiteReadme = read("website", "README.md");
const sourceMap = read("docs", "source-map.md");

const FORBIDDEN_ARTIFACT_TOKENS = [
    "2-Password-Legacy",
    "win-legacy",
    "cardLegacy",
    "Legacy Setup",
    "Legacy Portable",
    "dist:legacy",
    "electron-builder.legacy.yml --win"
];

test("retired Legacy Electron 22 build is not part of CI or npm scripts", () => {
    assert.ok(workflowFiles.length >= 5, "expected the split CI workflows to be present");
    for (const [name, workflow] of Object.entries(workflows)) {
        assert.doesNotMatch(workflow, /legacy/i, `workflow ${name} must not build or upload the retired Legacy build`);
        assert.doesNotMatch(workflow, /dist\/win-legacy/, `workflow ${name} must not reference dist/win-legacy`);
        assert.doesNotMatch(workflow, /electron-builder\.legacy\.yml/, `workflow ${name} must not reference the retired builder config`);
    }

    assert.equal(pkg.scripts["dist:legacy"], undefined, "dist:legacy script must be removed");
    for (const [name, command] of Object.entries(pkg.scripts) as Array<[string, string]>) {
        assert.doesNotMatch(
            command,
            /electron-builder\.legacy\.yml|win-legacy/,
            `script ${name} must not reference the retired Legacy build`
        );
    }
});

test("Legacy electron-builder config is retained only as a marked historical reference", () => {
    assert.match(legacyConfig, /HISTORICAL REFERENCE ONLY - NOT USED FOR NEW RELEASES/);
    assert.match(legacyConfig, /Electron 22\.3\.27 is retired/);
    assert.match(legacyConfig, /kept only to document how the old build was configured/);
});

test("portable ZIP and site assembly scripts never collect Legacy artifacts", () => {
    assert.doesNotMatch(portableZips, /legacy/i, "portable ZIP script must only target the modern Windows build");
    assert.doesNotMatch(portableZips, /2-Password-Legacy|win-legacy/);

    for (const token of ["2-Password-Legacy", "win-legacy", "electron-builder.legacy.yml"]) {
        assert.ok(!assembleSite.includes(token), `site assembly must not reference ${token}`);
    }
    assert.match(assembleSite, /Retired Electron 22 Legacy artifacts[\s\S]*intentionally never collected/);
});

test("desktop runtime and all 10 translations contain no Legacy Electron 22 branches or strings", () => {
    assert.doesNotMatch(mainSource, /isLegacy|electronMajor|updateLegacy|aboutDetailLegacy|Electron 22/i);
    assert.match(mainSource, /const updatesSupported = !isDev;/);

    for (const key of ["aboutDetailLegacy", "updateLegacyTitle", "updateLegacyDetail"]) {
        assert.ok(!i18nSource.includes(key), `src/i18n.ts must not contain ${key}`);
        assert.ok(!i18nJs.includes(key), `compiled src/i18n.js must not contain ${key}`);
    }
    assert.equal(webI18nJs, i18nJs, "website/app/i18n.js must stay in sync with compiled src/i18n.js");
    assert.doesNotMatch(i18nSource, /Legacy|Electron 22/i, "translation dictionaries must not describe the retired Legacy build");
    assert.doesNotMatch(i18nJs, /Legacy|Electron 22/i, "compiled translation dictionaries must not describe the retired Legacy build");

    const menuUpdates = [...i18nSource.matchAll(/^\s*menuUpdatesUnavailable:\s*"([^"]+)"/gm)].map((m) => m[1]);
    assert.equal(menuUpdates.length, 10, "menuUpdatesUnavailable must be present in all 10 dictionaries");
    for (const value of menuUpdates) {
        assert.doesNotMatch(value, /legacy|electron 22/i);
    }
});

test("landing/download pages, OS profiles, and checksum metadata contain no retired-build offer or mentions", () => {
    for (const [name, html] of [
        ["index.html", indexHtml],
        ["download.html", downloadHtml]
    ]) {
        for (const token of FORBIDDEN_ARTIFACT_TOKENS) {
            assert.ok(!html.includes(token), `${name} must not contain ${token}`);
        }
        assert.doesNotMatch(html, /href="downloads\/2-Password-Legacy/);
        assert.doesNotMatch(html, /data-rec-for="win-legacy"/);
        assert.doesNotMatch(html, /legacy/i, `${name} must not mention the retired Legacy build`);
        assert.doesNotMatch(html, /electron\s*22/i, `${name} must not mention Electron 22`);
        assert.match(html, /Windows 7\/8\/8\.1 is no longer supported/);
        assert.match(html, /Windows 7, 8, and 8\.1 are no longer supported/);
    }

    assert.ok(Array.isArray(downloads.files) && downloads.files.length > 0);
    for (const file of downloads.files) {
        assert.ok(!/legacy/i.test(file.name), `downloads.json still lists ${file.name}`);
    }
    assert.doesNotMatch(sums, /legacy/i, "SHA256SUMS.txt must not list Legacy artifacts");
});

test("README, SECURITY, website README, and source map state the Legacy retirement", () => {
    assert.match(readme, /Retired platform:/);
    assert.match(readme, /Windows 7 \/ 8 \/ 8\.1 \(retired\)/);
    assert.match(security, /It has been retired/);
    assert.match(websiteReadme, /Windows 7\/8\/8\.1 is directed to the web app/);
    assert.match(sourceMap, /Historical reference only: retired Windows 7\/8\/8\.1 build/);
    for (const doc of [readme, security, websiteReadme]) {
        assert.doesNotMatch(doc, /Electron\s*22/i, "user-facing support docs must not name the retired runtime");
    }

    for (const token of ["2-Password-Legacy", "win-legacy", "dist:legacy", "dist/win-legacy"]) {
        assert.ok(!readme.includes(token), `README must not advertise ${token}`);
        assert.ok(!websiteReadme.includes(token), `website/README.md must not advertise ${token}`);
        assert.ok(!security.includes(token), `SECURITY.md must not advertise ${token}`);
        assert.ok(!sourceMap.includes(token), `docs/source-map.md must not advertise ${token}`);
    }
});
