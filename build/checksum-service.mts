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

export interface DownloadEntry {
    name: string;
    bytes: number;
    size: string;
    sha256: string;
}

export class ChecksumService {
    #root: string;

    constructor(options: { root?: string } = {}) {
        this.#root = path.resolve(options.root || DEFAULT_ROOT);
    }

    get root(): string {
        return this.#root;
    }

    static formatSize(bytes: number): string {
        if (bytes >= 1024 * 1024) {
            return Math.round(bytes / (1024 * 1024)) + " MB";
        }
        if (bytes >= 1024) {
            return Math.round(bytes / 1024) + " KB";
        }
        return bytes + " B";
    }

    static sha256File(filePath: string): Promise<string> {
        return new Promise((resolve, reject) => {
            const hash = crypto.createHash("sha256");
            const stream = fs.createReadStream(filePath);
            stream.on("error", reject);
            stream.on("data", (chunk) => hash.update(chunk));
            stream.on("end", () => resolve(hash.digest("hex").toUpperCase()));
        });
    }

    #resolveDownloadsDir(downloadsDir: string): string {
        const baseDir = path.resolve(downloadsDir);
        if (!baseDir.startsWith(this.#root + path.sep)) {
            throw new Error(`Downloads directory must stay inside the repository: ${baseDir}`);
        }
        return baseDir;
    }

    formatSize(bytes: number): string {
        return ChecksumService.formatSize(bytes);
    }

    sha256File(filePath: string): Promise<string> {
        return ChecksumService.sha256File(filePath);
    }

    async listDownloads(downloadsDir: string): Promise<DownloadEntry[]> {
        const baseDir = this.#resolveDownloadsDir(downloadsDir);

        const entries = fs
            .readdirSync(baseDir, { withFileTypes: true })
            .filter((entry) => entry.isFile() && !CHECKSUM_METADATA_FILES.has(entry.name))
            .map((entry) => entry.name)
            .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));

        const result: DownloadEntry[] = [];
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

    async writeChecksumFiles(downloadsDir: string): Promise<DownloadEntry[]> {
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

export function formatSize(bytes: number): string {
    return ChecksumService.formatSize(bytes);
}

export function sha256File(filePath: string): Promise<string> {
    return ChecksumService.sha256File(filePath);
}

/** Default service bound to the repository root (used by the thin CLI wrapper). */
export const defaultChecksumService = new ChecksumService();

export function listDownloads(downloadsDir: string): Promise<DownloadEntry[]> {
    return defaultChecksumService.listDownloads(downloadsDir);
}

export function writeChecksumFiles(downloadsDir: string): Promise<DownloadEntry[]> {
    return defaultChecksumService.writeChecksumFiles(downloadsDir);
}
