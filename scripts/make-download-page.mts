#!/usr/bin/env node
/**
 * Generates website/download.html from website/index.html:
 * The full page is identical (all sections, styles, and scripts); the only difference is that
 * the Windows 10/11 links download "2 Password.exe" instead of "2 Password Setup.exe".
 *
 * The checksum table (CHECKSUMS) is left untouched because it must stay identical on both pages.
 *
 * Usage: node scripts/make-download-page.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const START = "<!-- CHECKSUMS:START -->";
const END = "<!-- CHECKSUMS:END -->";

const REPLACEMENTS = [
    ["2%20Password%20Setup.exe", "2%20Password.exe"],
    ["2 Password Setup.exe", "2 Password.exe"]
];

/** Builds the download.html content from index.html without writing to disk. */
export function buildDownloadPage(indexHtml: string): { html: string; total: number } {
    const startIndex = indexHtml.indexOf(START);
    const endIndex = indexHtml.indexOf(END);
    const hasChecksums = startIndex !== -1 && endIndex !== -1 && endIndex > startIndex;

    const segments = hasChecksums
        ? [indexHtml.slice(0, startIndex), indexHtml.slice(startIndex, endIndex + END.length), indexHtml.slice(endIndex + END.length)]
        : [indexHtml];

    let total = 0;
    const editableIndexes = hasChecksums ? [0, 2] : [0];
    for (const index of editableIndexes) {
        let segment = segments[index];
        for (const [from, to] of REPLACEMENTS) {
            const parts = segment.split(from);
            total += parts.length - 1;
            segment = parts.join(to);
        }
        segments[index] = segment;
    }

    return { html: segments.join(""), total };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const websiteDir = path.join(root, "website");
    const sourcePath = path.join(websiteDir, "index.html");
    const targetPath = path.join(websiteDir, "download.html");

    const source = fs.readFileSync(sourcePath, "utf8");
    const { html, total } = buildDownloadPage(source);

    if (total === 0) {
        throw new Error('Expected to find "2 Password Setup.exe" references in website/index.html');
    }
    if (html === source) {
        throw new Error("download.html generation produced no changes");
    }

    fs.writeFileSync(targetPath, html, "utf8");
    console.log(`Generated website/download.html from website/index.html (${total} replacements)`);
}
