#!/usr/bin/env node
/**
 * Thin CLI wrapper around `build/checksum-service.mjs`.
 *
 * Computes SHA-256 checksums for every downloadable file and writes:
 *   - SHA256SUMS.txt   (standard sha256sum format)
 *   - downloads.json   (name, size in bytes, human-readable size, checksum)
 *
 * Usage:
 *   node scripts/checksums.mjs [downloads directory]
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ChecksumService } from "../build/checksum-service.mjs";

export {
    CHECKSUM_METADATA_FILES,
    ChecksumService,
    formatSize,
    sha256File,
    listDownloads,
    writeChecksumFiles
} from "../build/checksum-service.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
    const service = new ChecksumService({ root });
    const target = path.resolve(process.argv[2] || path.join(root, "website", "downloads"));
    if (!target.startsWith(root + path.sep)) {
        console.error(`Downloads directory must stay inside the repository: ${target}`);
        process.exit(1);
    }
    let list;
    try {
        list = await service.writeChecksumFiles(target);
    } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
            console.error(`Downloads directory not found: ${target}`);
            process.exit(1);
        }
        throw error;
    }
    for (const item of list) {
        console.log(`${item.sha256}  ${item.name}  (${item.size})`);
    }
    console.log(`\nWrote SHA256SUMS.txt and downloads.json for ${list.length} files in ${target}`);
}
