#!/usr/bin/env node
/**
 * Computes SHA-256 checksums for every downloadable file and writes:
 *   - SHA256SUMS.txt   (standard sha256sum format)
 *   - downloads.json   (name, size in bytes, human-readable size, checksum)
 *
 * Usage:
 *   node scripts/checksums.mjs [downloads directory]
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const CHECKSUM_METADATA_FILES = new Set(["SHA256SUMS.txt", "SHA256SUMS.txt.asc", "downloads.json", ".gitkeep"]);

export function sha256File(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash("sha256");
        const stream = fs.createReadStream(filePath);
        stream.on("error", reject);
        stream.on("data", (chunk) => hash.update(chunk));
        stream.on("end", () => resolve(hash.digest("hex").toUpperCase()));
    });
}

export function formatSize(bytes) {
    if (bytes >= 1024 * 1024) {
        return Math.round(bytes / (1024 * 1024)) + " MB";
    }
    if (bytes >= 1024) {
        return Math.round(bytes / 1024) + " KB";
    }
    return bytes + " B";
}

export async function listDownloads(downloadsDir) {
    const entries = fs.readdirSync(downloadsDir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && !CHECKSUM_METADATA_FILES.has(entry.name))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));

    const result = [];
    for (const name of entries) {
        const filePath = path.join(downloadsDir, name);
        const bytes = fs.statSync(filePath).size;
        result.push({
            name,
            bytes,
            size: formatSize(bytes),
            sha256: await sha256File(filePath)
        });
    }
    return result;
}

export async function writeChecksumFiles(downloadsDir) {
    const list = await listDownloads(downloadsDir);

    const sums = list.map((item) => `${item.sha256}  ${item.name}`).join("\n") + (list.length ? "\n" : "");
    fs.writeFileSync(path.join(downloadsDir, "SHA256SUMS.txt"), sums, "utf8");
    fs.writeFileSync(
        path.join(downloadsDir, "downloads.json"),
        JSON.stringify({ generatedBy: "scripts/checksums.mjs", files: list }, null, 2) + "\n",
        "utf8"
    );

    return list;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
    const target = path.resolve(process.argv[2] || path.join(root, "website", "downloads"));
    if (!fs.existsSync(target)) {
        console.error(`Downloads directory not found: ${target}`);
        process.exit(1);
    }
    const list = await writeChecksumFiles(target);
    for (const item of list) {
        console.log(`${item.sha256}  ${item.name}  (${item.size})`);
    }
    console.log(`\nWrote SHA256SUMS.txt and downloads.json for ${list.length} files in ${target}`);
}
