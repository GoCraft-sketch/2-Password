/**
 * Build-layer site assembler.
 *
 * Assembles a deployable site directory (or updates website/ locally):
 *   1. Finds build outputs inside the dist directory and gives them fixed download names.
 *   2. Copies them into downloads/ and regenerates SHA256SUMS.txt and downloads.json.
 *   3. Updates the checksum table between CHECKSUMS:START / CHECKSUMS:END
 *      in index.html and download.html and refreshes every download size label.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChecksumService } from "./checksum-service.mjs";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const VERSION_RE = "\\d+\\.\\d+\\.\\d+";

/**
 * @typedef {{ dest: string, required: boolean, from?: string, test?: (name: string) => boolean }} SiteRule
 * @typedef {{ name: string, path: string, mtimeMs: number }} WalkedFile
 * @typedef {WalkedFile & { root: string }} CandidateFile
 * @typedef {{ name: string, bytes: number, size: string, sha256: string }} DownloadEntry
 * @typedef {{ artifacts: string[], site: string, out: string | null, strict: boolean }} SiteArgs
 * @typedef {{ log: (...args: unknown[]) => void }} LoggerLike
 */

export const RULES = /** @type {SiteRule[]} */ ([
    // Windows 10/11 (x64)
    { dest: "2 Password Setup.exe", required: true, test: (n) => new RegExp(`^2-Password-Setup-${VERSION_RE}\\.exe$`).test(n) },
    { dest: "2 Password.exe", required: true, from: "2 Password Setup.exe" },
    { dest: "2-Password-Portable.exe", required: true, test: (n) => new RegExp(`^2-Password-Portable-${VERSION_RE}\\.exe$`).test(n) },
    { dest: "2-Password-Portable.zip", required: true, test: (n) => new RegExp(`^2-Password-${VERSION_RE}-win-x64\\.zip$`).test(n) },
    // Retired Electron 22 Legacy artifacts for Windows 7/8/8.1 are intentionally never collected.
    // Linux x64
    {
        dest: "2-Password-Linux-x86_64.AppImage",
        required: true,
        test: (n) => new RegExp(`^2-Password-${VERSION_RE}-linux-x86_64\\.AppImage$`).test(n)
    },
    { dest: "2-Password-Linux-amd64.deb", required: true, test: (n) => new RegExp(`^2-Password-${VERSION_RE}-linux-amd64\\.deb$`).test(n) },
    {
        dest: "2-Password-Linux-x86_64.rpm",
        required: true,
        test: (n) => new RegExp(`^2-Password-${VERSION_RE}-linux-x86_64\\.rpm$`).test(n)
    },
    {
        dest: "2-Password-Linux-x64.pkg.tar.xz",
        required: true,
        test: (n) => new RegExp(`^2-Password-${VERSION_RE}-linux-x64\\.pkg\\.tar\\.xz$`).test(n)
    },
    {
        dest: "2-Password-Linux-x64.tar.gz",
        required: true,
        test: (n) => new RegExp(`^2-Password-${VERSION_RE}-linux-x64\\.tar\\.gz$`).test(n)
    },
    {
        dest: "2-Password-Linux-x86_64.flatpak",
        required: false,
        test: (n) => new RegExp(`^2-Password-${VERSION_RE}-linux-(x86_64|x64)\\.flatpak$`).test(n)
    },
    // Windows ARM64
    {
        dest: "2-Password-Setup-arm64.exe",
        required: false,
        test: (n) => new RegExp(`^2-Password-Setup-arm64-${VERSION_RE}\\.exe$`).test(n)
    },
    {
        dest: "2-Password-Portable-arm64.exe",
        required: false,
        test: (n) => new RegExp(`^2-Password-Portable-arm64-${VERSION_RE}\\.exe$`).test(n)
    },
    // Linux ARM64
    {
        dest: "2-Password-Linux-arm64.AppImage",
        required: false,
        test: (n) => new RegExp(`^2-Password-${VERSION_RE}-linux-(arm64|aarch64)\\.AppImage$`).test(n)
    },
    {
        dest: "2-Password-Linux-arm64.deb",
        required: false,
        test: (n) => new RegExp(`^2-Password-${VERSION_RE}-linux-arm64\\.deb$`).test(n)
    },
    {
        dest: "2-Password-Linux-aarch64.rpm",
        required: false,
        test: (n) => new RegExp(`^2-Password-${VERSION_RE}-linux-aarch64\\.rpm$`).test(n)
    },
    {
        dest: "2-Password-Linux-arm64.tar.gz",
        required: false,
        test: (n) => new RegExp(`^2-Password-${VERSION_RE}-linux-arm64\\.tar\\.gz$`).test(n)
    },
    // macOS (x64 + arm64)
    { dest: "2-Password-mac-x64.dmg", required: false, test: (n) => new RegExp(`^2-Password-${VERSION_RE}-mac-x64\\.dmg$`).test(n) },
    { dest: "2-Password-mac-arm64.dmg", required: false, test: (n) => new RegExp(`^2-Password-${VERSION_RE}-mac-arm64\\.dmg$`).test(n) },
    { dest: "2-Password-mac-x64.zip", required: false, test: (n) => new RegExp(`^2-Password-${VERSION_RE}-mac-x64\\.zip$`).test(n) },
    { dest: "2-Password-mac-arm64.zip", required: false, test: (n) => new RegExp(`^2-Password-${VERSION_RE}-mac-arm64\\.zip$`).test(n) }
]);

const CHECKSUM_START = "<!-- CHECKSUMS:START -->";
const CHECKSUM_END = "<!-- CHECKSUMS:END -->";

/**
 * @param {string[]} argv
 * @param {string} root
 * @param {LoggerLike} [logger]
 * @returns {SiteArgs | null} null when help was requested.
 */
export function parseArgs(argv, root = DEFAULT_ROOT, logger = console) {
    /** @type {SiteArgs} */
    const args = {
        artifacts: [],
        site: path.join(root, "website"),
        out: null,
        strict: false
    };
    for (let i = 2; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--artifacts") args.artifacts.push(path.resolve(argv[++i]));
        else if (arg === "--site") args.site = path.resolve(argv[++i]);
        else if (arg === "--out") args.out = path.resolve(argv[++i]);
        else if (arg === "--strict") args.strict = true;
        else if (arg === "--help" || arg === "-h") {
            logger.log("Usage: node scripts/assemble-site.mjs [--artifacts dir]... [--site website] [--out _site] [--strict]");
            return null;
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    if (args.artifacts.length === 0) {
        args.artifacts = [path.join(root, "dist"), path.join(root, "dist-linux")].filter((dir) => fs.existsSync(dir));
    }
    return args;
}

/**
 * @param {string} dir
 * @returns {WalkedFile[]}
 */
function walkFiles(dir) {
    /** @type {WalkedFile[]} */
    const result = [];
    if (!fs.existsSync(dir)) return result;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            result.push(...walkFiles(full));
        } else if (entry.isFile()) {
            result.push({ name: entry.name, path: full, mtimeMs: fs.statSync(full).mtimeMs });
        }
    }
    return result;
}

/**
 * @param {string} name
 * @returns {number[]}
 */
function versionOf(name) {
    const match = name.match(/(\d+)\.(\d+)\.(\d+)/);
    return match ? match.slice(1).map(Number) : [0, 0, 0];
}

/**
 * @param {CandidateFile} a
 * @param {CandidateFile} b
 * @returns {number}
 */
function compareCandidates(a, b) {
    const va = versionOf(a.name);
    const vb = versionOf(b.name);
    for (let i = 0; i < 3; i++) {
        if (va[i] !== vb[i]) return vb[i] - va[i];
    }
    return b.mtimeMs - a.mtimeMs;
}

/**
 * @param {string} siteDir
 * @param {string} outDir
 * @returns {void}
 */
function copySite(siteDir, outDir) {
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    for (const entry of fs.readdirSync(siteDir, { withFileTypes: true })) {
        if (entry.name === "downloads") continue;
        const from = path.join(siteDir, entry.name);
        const to = path.join(outDir, entry.name);
        fs.cpSync(from, to, { recursive: true });
    }
}

/**
 * @param {unknown} text
 * @returns {string}
 */
function escapeHtml(text) {
    return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * @param {DownloadEntry[]} files
 * @returns {string}
 */
function renderChecksumRows(files) {
    const rows = files.map(
        (file) => `                <div class="checksum-row" role="row">
                    <span class="checksum-name" role="cell"><bdi dir="ltr">${escapeHtml(file.name)}</bdi></span>
                    <span class="checksum-size" role="cell"><bdi dir="ltr">${escapeHtml(file.size)}</bdi></span>
                    <code class="checksum-hash" role="cell" dir="ltr">${escapeHtml(file.sha256)}</code>
                </div>`
    );

    return `\n            <div class="checksum-list" role="table" aria-label="File SHA-256 checksums">
                <div class="checksum-row checksum-head" role="row" aria-hidden="true">
                    <span role="columnheader">File</span>
                    <span role="columnheader">Size</span>
                    <span role="columnheader">SHA-256</span>
                </div>
${rows.join("\n")}
            </div>\n            `;
}

/**
 * @param {string} htmlPath
 * @param {DownloadEntry[]} files
 * @returns {boolean}
 */
function updateChecksumBlock(htmlPath, files) {
    if (!fs.existsSync(htmlPath)) return false;
    let html = fs.readFileSync(htmlPath, "utf8");
    const start = html.indexOf(CHECKSUM_START);
    const end = html.indexOf(CHECKSUM_END);
    if (start === -1 || end === -1 || end < start) {
        throw new Error(`Checksum markers not found in ${htmlPath}`);
    }
    const block = renderChecksumRows(files);
    html = html.slice(0, start + CHECKSUM_START.length) + block + html.slice(end);
    fs.writeFileSync(htmlPath, html, "utf8");
    return true;
}

const SIZE_VALUE_RE = "\\d+ (?:MB|KB|B)";

/**
 * @param {string} text
 * @returns {string}
 */
function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Refreshes every human-readable download size on a landing page (buttons, platform
 * cards, FAQ copy and the PROFILES object) so the deployed pages stay consistent with
 * the artifacts rebuilt and served by the current site build.
 *
 * @param {string} html
 * @param {DownloadEntry[] | null | undefined} files
 * @returns {string}
 */
export function syncSizeLabels(html, files) {
    const sizes = new Map((files || []).map((file) => [file.name, file.size]));
    /** @param {string} name @returns {string | null} */
    const sizeOf = (name) => sizes.get(name) ?? null;
    let output = html;

    // JS PROFILES entries: update the size suffix of heroSub/cardSize/cardBtnSub/ctaSub using the profile's `file`.
    output = output.replace(/\{[^{}]*\bfile:\s*"([^"]*)"[^{}]*\}/g, (block, file) => {
        const size = sizeOf(file);
        if (!size) return block;
        return block.replace(
            /^([ \t]*(?:heroSub|cardSize|cardBtnSub|ctaSub):\s*"[^"]*?)\d+ (?:MB|KB|B)(")/gm,
            (line, prefix, quote) => `${prefix}${size}${quote}`
        );
    });

    const setupSize = sizeOf("2 Password Setup.exe");
    const portableSize = sizeOf("2-Password-Portable.exe");
    if (setupSize) {
        output = output.replace(
            /(<strong id="cardSize"[^>]*>)\d+ (?:MB|KB|B)(<\/strong>)/g,
            (match, open, close) => `${open}${setupSize}${close}`
        );
        output = output.replace(/(Direct download • )\d+ (?:MB|KB|B)/g, (match, prefix) => `${prefix}${setupSize}`);
    }
    if (setupSize && portableSize) {
        output = output.replace(
            /(The installer is about <bdi dir="ltr">)\d+ (?:MB|KB|B)(<\/bdi>, the portable build about <bdi dir="ltr">)\d+ (?:MB|KB|B)(<\/bdi>)/g,
            (match, before, middle, after) => `${before}${setupSize}${middle}${portableSize}${after}`
        );
    }

    // Platform-card labels that do not print the file name next to the size.
    const labelFiles = [
        ["Crostini", "2-Password-Linux-amd64.deb"],
        ["Most distributions", "2-Password-Linux-x86_64.AppImage"],
        ["Ubuntu / Debian", "2-Password-Linux-amd64.deb"],
        ["Fedora / openSUSE", "2-Password-Linux-x86_64.rpm"],
        ["Arch Linux", "2-Password-Linux-x64.pkg.tar.xz"],
        ["General package", "2-Password-Linux-x64.tar.gz"]
    ];
    for (const [label, file] of labelFiles) {
        const size = sizeOf(file);
        if (!size) continue;
        const pattern = new RegExp(`(${escapeRegExp(label)} • )${SIZE_VALUE_RE}`, "g");
        output = output.replace(pattern, (match, prefix) => `${prefix}${size}`);
    }

    // File-name labels (buttons, cards, CTA, JS strings and the FAQ copy).
    for (const name of [...sizes.keys()].sort((a, b) => b.length - a.length)) {
        const size = sizes.get(name);
        const pattern = new RegExp(`(${escapeRegExp(name)} • )${SIZE_VALUE_RE}`, "g");
        output = output.replace(pattern, (match, prefix) => `${prefix}${size}`);
    }

    return output;
}

export class SiteAssembler {
    /** @type {string} */
    #root;
    /** @type {ChecksumService} */
    #checksumService;
    /** @type {LoggerLike} */
    #logger;

    /**
     * @param {{ root?: string, checksumService?: ChecksumService, logger?: LoggerLike }} [options]
     */
    constructor(options = {}) {
        this.#root = path.resolve(options.root || DEFAULT_ROOT);
        this.#checksumService = options.checksumService || new ChecksumService({ root: this.#root });
        this.#logger = { log: (options.logger && options.logger.log) || console.log };
    }

    /** @returns {string} */
    get root() {
        return this.#root;
    }

    /**
     * @param {string[]} argv
     * @returns {SiteArgs | null}
     */
    parseArgs(argv) {
        return parseArgs(argv, this.#root, this.#logger);
    }

    /**
     * Validates the arguments, copies artifacts, writes checksum files and refreshes
     * the checksum table and size labels on both landing pages.
     *
     * @param {SiteArgs} args
     * @returns {Promise<{
     *     siteRoot: string,
     *     files: DownloadEntry[],
     *     missingOptional: string[],
     *     updatedPages: number,
     *     sizeUpdatedPages: number,
     *     artifacts: string[]
     * }>}
     */
    async assemble(args) {
        if (!fs.existsSync(args.site)) {
            throw new Error(`Site directory not found: ${args.site}`);
        }
        if (args.artifacts.length === 0) {
            throw new Error("Artifacts directory not found (looked for dist and dist-linux)");
        }
        for (const [index, dir] of args.artifacts.entries()) {
            // In build mode, never let a missing Linux folder abort an explicit --out run.
            if (!fs.existsSync(dir) && (args.strict || index === 0)) {
                throw new Error(`Artifacts directory not found: ${dir}`);
            }
        }
        args.artifacts = args.artifacts.filter((dir) => fs.existsSync(dir));

        const siteRoot = args.out || args.site;
        if (args.out) {
            copySite(args.site, args.out);
        }

        const downloadsDir = path.join(siteRoot, "downloads");
        fs.mkdirSync(downloadsDir, { recursive: true });

        // Remove unknown files so previous-version or retired-artifact copies do not linger.
        const managedNames = new Set(RULES.map((rule) => rule.dest));
        const keepFiles = new Set(["SHA256SUMS.txt", "SHA256SUMS.txt.asc", "downloads.json", ".gitkeep"]);
        for (const entry of fs.readdirSync(downloadsDir, { withFileTypes: true })) {
            if (entry.isFile() && !managedNames.has(entry.name) && !keepFiles.has(entry.name)) {
                fs.rmSync(path.join(downloadsDir, entry.name), { force: true });
            }
        }

        const candidates = args.artifacts.flatMap((dir) => walkFiles(dir).map((file) => ({ ...file, root: dir })));
        /** @type {Map<string, CandidateFile>} */
        const copied = new Map();
        /** @type {string[]} */
        const missingOptional = [];

        for (const rule of RULES) {
            if (rule.from || !rule.test) continue;
            const test = rule.test;

            const matches = candidates.filter((file) => test(file.name)).sort(compareCandidates);

            if (matches.length === 0) {
                if (rule.required || args.strict) {
                    throw new Error(`Missing required artifact for "${rule.dest}" in ${args.artifacts}`);
                }
                missingOptional.push(rule.dest);
                continue;
            }

            const best = matches[0];
            const destPath = path.join(downloadsDir, rule.dest);
            fs.copyFileSync(best.path, destPath);
            copied.set(rule.dest, best);
        }

        for (const rule of RULES) {
            if (!rule.from) continue;
            const source = copied.get(rule.from);
            if (!source) {
                if (rule.required || args.strict) {
                    throw new Error(`Missing source artifact "${rule.from}" for "${rule.dest}"`);
                }
                continue;
            }
            fs.copyFileSync(source.path, path.join(downloadsDir, rule.dest));
        }

        const files = await this.#checksumService.writeChecksumFiles(downloadsDir);

        let updatedPages = 0;
        let sizeUpdatedPages = 0;
        for (const page of ["index.html", "download.html"]) {
            const pagePath = path.join(siteRoot, page);
            if (updateChecksumBlock(pagePath, files)) {
                updatedPages++;
                const html = fs.readFileSync(pagePath, "utf8");
                const updated = syncSizeLabels(html, files);
                if (updated !== html) {
                    fs.writeFileSync(pagePath, updated, "utf8");
                    sizeUpdatedPages++;
                }
            }
        }

        return { siteRoot, files, missingOptional, updatedPages, sizeUpdatedPages, artifacts: args.artifacts };
    }

    /**
     * Runs the CLI: parses arguments, assembles the site, and logs a summary.
     *
     * @param {string[]} argv
     * @returns {Promise<void>}
     */
    async runCli(argv) {
        const args = this.parseArgs(argv);
        if (!args) return;

        const summary = await this.assemble(args);
        this.#logger.log(`Artifacts: ${summary.artifacts.join(", ")}`);
        this.#logger.log(`Site:      ${summary.siteRoot}`);
        this.#logger.log(
            `Downloaded files: ${summary.files.length} (checksum table updated in ${summary.updatedPages} pages, size labels updated in ${summary.sizeUpdatedPages} pages)`
        );
        for (const item of summary.files) {
            this.#logger.log(`  ${item.name}  ${item.size}  ${item.sha256}`);
        }
        if (summary.missingOptional.length) {
            this.#logger.log(`Optional artifacts not built here (skipped): ${summary.missingOptional.join(", ")}`);
        }
    }
}
