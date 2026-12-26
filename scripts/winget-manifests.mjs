#!/usr/bin/env node
/**
 * Generates the three WinGet manifest files (version / installer / defaultLocale)
 * from the package.json version and the SHA-256 of the modern Windows installer.
 *
 * Usage:
 *   node scripts/winget-manifests.mjs --owner <github-user> --repo <repo>
 *   node scripts/winget-manifests.mjs --repo-full <owner>/<repo>
 *   node scripts/winget-manifests.mjs --owner ... --repo ... --installer-url <url> --out <dir>
 *
 * Defaults:
 *   Installer: website/downloads/2 Password Setup.exe
 *   Directory: winget-manifests/
 *   URL:       https://github.com/<owner>/<repo>/releases/download/v<version>/2-Password-Setup-<version>.exe
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PUBLISHER = "Abdo";
export const PACKAGE_IDENTIFIER = "Abdo.TwoPassword";
export const DEFAULT_INSTALLER = path.join(root, "website", "downloads", "2 Password Setup.exe");

function parseArgs(argv) {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    const args = {
        owner: "",
        repo: "",
        version: pkg.version,
        installer: DEFAULT_INSTALLER,
        out: path.join(root, "winget-manifests"),
        repoFull: "",
        installerUrl: ""
    };
    for (let i = 2; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--owner") args.owner = argv[++i];
        else if (arg === "--repo") args.repo = argv[++i];
        else if (arg === "--repo-full") args.repoFull = argv[++i];
        else if (arg === "--version") args.version = argv[++i];
        else if (arg === "--installer") args.installer = path.resolve(argv[++i]);
        else if (arg === "--installer-url") args.installerUrl = argv[++i];
        else if (arg === "--out") args.out = path.resolve(argv[++i]);
        else if (arg === "--help" || arg === "-h") {
            console.log(
                "Usage: node scripts/winget-manifests.mjs --owner <user> --repo <repo> [--version x.y.z] [--installer file] [--installer-url url] [--out dir]"
            );
            process.exit(0);
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    if (!args.owner || !args.repo) {
        const envRepo = process.env.GITHUB_REPOSITORY || args.repoFull;
        if (envRepo && envRepo.includes("/")) {
            [args.owner, args.repo] = envRepo.split("/");
        }
    }
    if (args.installerUrl) {
        // When an explicit installer URL is passed, owner/repo are optional, but are still used for informational links when available.
        if (!args.owner) args.owner = "GoCraft-sketch";
        if (!args.repo) args.repo = "2-Password";
    }
    if (!/^[A-Za-z0-9_.-]+$/.test(args.owner) || !/^[A-Za-z0-9_.-]+$/.test(args.repo)) {
        throw new Error("Provide a valid GitHub owner and repo (--owner and --repo, or --repo-full owner/repo).");
    }
    return args;
}

function sha256(filePath) {
    const hash = crypto.createHash("sha256");
    hash.update(fs.readFileSync(filePath));
    return hash.digest("hex").toUpperCase();
}

function yamlString(value) {
    // Use the folded block style (|) for long multiline text.
    if (String(value).includes("\n")) {
        const indent = "  ";
        return (
            "|-\n" +
            String(value)
                .split("\n")
                .map((line) => indent + line)
                .join("\n")
        );
    }
    return JSON.stringify(String(value));
}

/**
 * Generates manifests and returns their details. Can be called programmatically (for example by scripts/winget-install-local.mjs).
 * @param {{owner?: string, repo?: string, version?: string, installer: string, out: string, installerUrl?: string}} options
 */
export function generateManifests(options) {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    const version = options.version || pkg.version;
    const owner = options.owner || "GoCraft-sketch";
    const repo = options.repo || "2-Password";
    const installer = options.installer || DEFAULT_INSTALLER;
    const out = options.out || path.join(root, "winget-manifests");
    if (!fs.existsSync(installer)) {
        throw new Error(`Installer not found: ${installer}`);
    }

    const repoUrl = `https://github.com/${owner}/${repo}`;
    const releaseUrl = `${repoUrl}/releases/download/v${version}`;
    const installerName = `2-Password-Setup-${version}.exe`;
    const installerUrl = options.installerUrl || `${releaseUrl}/${installerName}`;
    const installerSha = sha256(installer);
    const licenseUrl = `${repoUrl}/blob/main/LICENSE`;

    const schemaHeader = (type) => `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.1.10.0.schema.json`;

    const versionYaml = [
        schemaHeader("version"),
        `PackageIdentifier: ${PACKAGE_IDENTIFIER}`,
        `PackageVersion: ${version}`,
        `DefaultLocale: en-US`,
        `ManifestType: version`,
        `ManifestVersion: 1.10.0`,
        ""
    ].join("\n");

    const installerYaml = [
        schemaHeader("installer"),
        `PackageIdentifier: ${PACKAGE_IDENTIFIER}`,
        `PackageVersion: ${version}`,
        `InstallerLocale: en-US`,
        `Platform:`,
        `  - Windows.Desktop`,
        `MinimumOSVersion: 10.0.17763.0`,
        `InstallerType: nullsoft`,
        `Scope: user`,
        `InstallModes:`,
        `  - interactive`,
        `  - silent`,
        `  - silentWithProgress`,
        `UpgradeBehavior: install`,
        `Installers:`,
        `  - Architecture: x64`,
        `    InstallerUrl: ${installerUrl}`,
        `    InstallerSha256: ${installerSha}`,
        `ManifestType: installer`,
        `ManifestVersion: 1.10.0`,
        ""
    ].join("\n");

    const shortDescription = "Offline password and passphrase generator with strength checker and 10-language UI.";
    const description = [
        "2 Password is an offline password and passphrase (Diceware) generator and strength checker for Windows, Linux, macOS and Chrome OS.",
        "It creates random passwords and EFF Diceware passphrases locally using a CSPRNG, shows entropy in bits, supports batch generation and optional clipboard auto-clear, and works without an internet connection.",
        `Version ${version} adds a 10-language interface (Arabic, English, Chinese, German, Turkish, French, Tunisian Arabic, Spanish, Hindi and Esperanto) selectable from a globe-icon menu with flags and native language names.`
    ].join("\n");

    const localeYaml = [
        schemaHeader("defaultLocale"),
        `PackageIdentifier: ${PACKAGE_IDENTIFIER}`,
        `PackageVersion: ${version}`,
        `PackageLocale: en-US`,
        `Publisher: ${PUBLISHER}`,
        `PublisherUrl: ${repoUrl}`,
        `PublisherSupportUrl: ${repoUrl}/issues`,
        `PackageName: 2 Password`,
        `PackageUrl: ${repoUrl}`,
        `License: MIT`,
        `LicenseUrl: ${licenseUrl}`,
        `Copyright: Copyright © 2026 Abdo`,
        `ShortDescription: ${yamlString(shortDescription)}`,
        `Description: ${yamlString(description)}`,
        `Tags:`,
        `  - password`,
        `  - password-generator`,
        `  - passphrase`,
        `  - diceware`,
        `  - security`,
        `  - offline`,
        `  - privacy`,
        `ReleaseNotesUrl: ${repoUrl}/releases/tag/v${version}`,
        `ManifestType: defaultLocale`,
        `ManifestVersion: 1.10.0`,
        ""
    ].join("\n");

    const dir = path.join(out, "manifests", "a", PUBLISHER, "TwoPassword", version);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${PACKAGE_IDENTIFIER}.yaml`), versionYaml, "utf8");
    fs.writeFileSync(path.join(dir, `${PACKAGE_IDENTIFIER}.installer.yaml`), installerYaml, "utf8");
    fs.writeFileSync(path.join(dir, `${PACKAGE_IDENTIFIER}.locale.en-US.yaml`), localeYaml, "utf8");

    return { dir, installerUrl, installerSha, version, owner, repo };
}

function main() {
    const args = parseArgs(process.argv);
    const result = generateManifests(args);
    console.log(`WinGet manifests generated for ${PACKAGE_IDENTIFIER} ${result.version}`);
    console.log(`Installer: ${result.installerUrl}`);
    console.log(`SHA-256:   ${result.installerSha}`);
    console.log(`Output:    ${result.dir}`);
    console.log('Validate with:  winget validate --manifest "' + result.dir + '"');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        main();
    } catch (error) {
        console.error(`winget-manifests failed: ${error.message}`);
        process.exit(1);
    }
}
