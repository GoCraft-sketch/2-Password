#!/usr/bin/env node
/**
 * Thin CLI wrapper around `build/site-assembler.mjs`.
 *
 * Assembles a deployable site directory (or updates website/ locally):
 *   1. Finds build outputs inside the dist directory and gives them fixed download names.
 *   2. Copies them into downloads/ and regenerates SHA256SUMS.txt and downloads.json.
 *   3. Updates the checksum table between CHECKSUMS:START / CHECKSUMS:END
 *      in index.html and download.html.
 *
 * Usage:
 *   node scripts/assemble-site.mjs                        # update website/ in place
 *   node scripts/assemble-site.mjs --out _site            # create a standalone deploy directory
 *   node scripts/assemble-site.mjs --artifacts artifacts --out _site --strict
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SiteAssembler } from "../build/site-assembler.mjs";

export { SiteAssembler, RULES, parseArgs, syncSizeLabels } from "../build/site-assembler.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
    new SiteAssembler({ root }).runCli(process.argv).catch((error) => {
        console.error(`assemble-site failed: ${error.message}`);
        process.exit(1);
    });
}
