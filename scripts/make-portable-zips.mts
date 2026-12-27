#!/usr/bin/env node
/**
 * Thin CLI wrapper around `build/portable-zip-builder.mjs`.
 *
 * Builds a compressed portable ZIP package (no installation) from the Windows win-unpacked directory:
 *   dist/win-modern/win-unpacked  -> dist/win-modern/2-Password-<version>-win-x64.zip
 *
 * Usage: node scripts/make-portable-zips.mjs [--only modern]
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PortableZipBuilder } from "../build/portable-zip-builder.mjs";

export { PortableZipBuilder, crc32Update } from "../build/portable-zip-builder.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
    try {
        const builder = new PortableZipBuilder({ root });
        const only = builder.parseOnly(process.argv.slice(2));
        const { built } = await builder.buildAll(only);
        if (built === 0) {
            console.error("No win-unpacked folders were found - run the Windows build first.");
            process.exit(1);
        }
    } catch (error) {
        console.error(`make-portable-zips failed: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
    }
}
