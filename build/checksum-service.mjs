/**
 * Build-layer checksum service.
 *
 * Computes SHA-256 checksums for every downloadable file and writes:
 *   - SHA256SUMS.txt   (standard sha256sum format)
 *   - downloads.json   (name, size in bytes, human-readable size, checksum)
 *
 * It refuses to operate on directories outside the repository root so a
 * mistyped CLI argument cannot hash or overwrite arbitrary files.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const CHECKSUM_METADATA_FILES = new Set(["SHA256SUMS.txt", "SHA256SUMS.txt.asc", "downloads.json", ".gitkeep"]);

/**
 * @typedef {{
 *     name: string,
 *     bytes: number,
 *     size: string,
 *     sha256: string
 * }} DownloadEntry
 */

export class ChecksumService {
    /** @type {string} */
    #root;

    /**
     * @param {{ root?: string }} [options]
     */
    constructor(options = {}) {
        this.#root = path.resolve(options.root || DEFAULT_ROOT);
    }

    /** @returns {string} */
    get root() {
        return this.#root;
    }

    /**
     * @param {number} bytes
     * @returns {string}
     */
    static formatSize(bytes) {
        if (bytes >= 1024 * 1024) {
            return Math.round(bytes / (1024 * 1024)) + " MB";
        }
        if (bytes >= 1024) {
            return Math.round(bytes / 1024) + " KB";
        }
        return bytes + " B";
    }

    /**
     * @param {string} filePath
     * @returns {Promise<string>}
     */
    static sha256File(filePath) {
        return new Promise((resolve, reject) => {
            const hash = crypto.createHash("sha256");
            const stream = fs.createReadStream(filePath);
            stream.on("error", reject);
            stream.on("data", (chunk) => hash.update(chunk));
            stream.on("end", () => resolve(hash.digest("hex").toUpperCase()));
        });
    }

    /**
     * @param {string} downloadsDir
     * @returns {string}
     */
    #resolveDownloadsDir(downloadsDir) {
        const baseDir = path.resolve(downloadsDir);
        if (!baseDir.startsWith(this.#root + path.sep)) {
            throw new Error(`Downloads directory must stay inside the repository: ${baseDir}`);
        }
        return baseDir;
    }

    /**
     * @param {number} bytes
     * @returns {string}
     */
    formatSize(bytes) {
        return ChecksumService.formatSize(bytes);
    }

    /**
     * @param {string} filePath
     * @returns {Promise<string>}
     */
    sha256File(filePath) {
        return ChecksumService.sha256File(filePath);
    }

    /**
     * @param {string} downloadsDir
     * @returns {Promise<DownloadEntry[]>}
     */
    async listDownloads(downloadsDir) {
        const baseDir = this.#resolveDownloadsDir(downloadsDir);

        const entries = fs
            .readdirSync(baseDir, { withFileTypes: true })
            .filter((entry) => entry.isFile() && !CHECKSUM_METADATA_FILES.has(entry.name))
            .map((entry) => entry.name)
            .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));

        /** @type {DownloadEntry[]} */
        const result = [];
        for (const name of entries) {
            const filePath = path.join(baseDir, name);
            const bytes = fs.statSync(filePath).size;
            result.push({
                name,
                bytes,
                size: this.formatSize(bytes),
                sha256: await this.sha256File(filePath)
            });
        }
        return result;
    }

    /**
     * @param {string} downloadsDir
     * @returns {Promise<DownloadEntry[]>}
     */
    async writeChecksumFiles(downloadsDir) {
        const baseDir = this.#resolveDownloadsDir(downloadsDir);

        const list = await this.listDownloads(baseDir);

        const sums = list.map((item) => `${item.sha256}  ${item.name}`).join("\n") + (list.length ? "\n" : "");
        fs.writeFileSync(path.join(baseDir, "SHA256SUMS.txt"), sums, "utf8");
        // Keep the historical generator id so existing downloads.json files stay byte-for-byte compatible.
        fs.writeFileSync(
            path.join(baseDir, "downloads.json"),
            JSON.stringify({ generatedBy: "scripts/checksums.mjs", files: list }, null, 2) + "\n",
            "utf8"
        );

        return list;
    }
}

/**
 * @param {number} bytes
 * @returns {string}
 */
export function formatSize(bytes) {
    return ChecksumService.formatSize(bytes);
}

/**
 * @param {string} filePath
 * @returns {Promise<string>}
 */
export function sha256File(filePath) {
    return ChecksumService.sha256File(filePath);
}

/** Default service bound to the repository root (used by the thin CLI wrapper). */
export const defaultChecksumService = new ChecksumService();

/**
 * @param {string} downloadsDir
 * @returns {Promise<DownloadEntry[]>}
 */
export function listDownloads(downloadsDir) {
    return defaultChecksumService.listDownloads(downloadsDir);
}

/**
 * @param {string} downloadsDir
 * @returns {Promise<DownloadEntry[]>}
 */
export function writeChecksumFiles(downloadsDir) {
    return defaultChecksumService.writeChecksumFiles(downloadsDir);
}
