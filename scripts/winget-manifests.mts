#!/usr/bin/env node
/**
 * Thin CLI wrapper around `build/winget-manifest-builder.mjs`.
 *
 * Generates the three WinGet manifest files (version / installer / defaultLocale)
 * from the package.json version and the SHA-256 of the modern Windows installer.
 *
 * Usage:
 *   node scripts/winget-manifests.mjs --owner <github-user> --repo <repo>
 *   node scripts/winget-manifests.mjs --repo-full <owner>/<repo>
 *   node scripts/winget-manifests.mjs --owner ... --repo ... --installer-url <url> --out <dir>
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WinGetManifestBuilder } from "../build/winget-manifest-builder.mjs";

export {
    PUBLISHER,
    PACKAGE_IDENTIFIER,
    DEFAULT_INSTALLER,
    WinGetManifestBuilder,
    generateManifests
} from "../build/winget-manifest-builder.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
    try {
        new WinGetManifestBuilder({ root }).runCli(process.argv);
    } catch (error) {
        console.error(`winget-manifests failed: ${error instanceof Error ? error.message : String(error)}`);
        process.exit(1);
    }
}
