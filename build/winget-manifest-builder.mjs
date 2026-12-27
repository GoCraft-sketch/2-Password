/**
 * Build-layer WinGet manifest generator.
 *
 * Generates the three WinGet manifest files (version / installer / defaultLocale)
 * from the package.json version and the SHA-256 of the modern Windows installer.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const PUBLISHER = "Abdo";
export const PACKAGE_IDENTIFIER = "Abdo.TwoPassword";
export const DEFAULT_INSTALLER = path.join(DEFAULT_ROOT, "website", "downloads", "2 Password Setup.exe");

/**
 * @typedef {{
 *     owner: string,
 *     repo: string,
 *     version: string,
 *     installer: string,
 *     out: string,
 *     repoFull: string,
 *     installerUrl: string
 * }} ParsedArgs
 * @typedef {{
 *     owner?: string,
 *     repo?: string,
 *     version?: string,
 *     installer?: string,
 *     out?: string,
 *     installerUrl?: string,
 *     repoFull?: string
 * }} ManifestOptions
 * @typedef {{
 *     dir: string,
 *     installerUrl: string,
 *     installerSha: string,
 *     version: string,
 *     owner: string,
 *     repo: string
 * }} ManifestResult
 */

/**
 * @param {string} filePath
 * @returns {string}
 */
function sha256(filePath) {
    const hash = crypto.createHash("sha256");
    hash.update(fs.readFileSync(filePath));
    return hash.digest("hex").toUpperCase();
}

/**
 * @param {unknown} value
 * @returns {string}
 */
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

const USAGE =
    "Usage: node scripts/winget-manifests.mjs --owner <user> --repo <repo> [--version x.y.z] [--installer file] [--installer-url url] [--out dir]";

export class WinGetManifestBuilder {
    /** @type {string} */
    #root;
    /** @type {{ log: (...args: unknown[]) => void }} */
    #logger;

    /**
     * @param {{ root?: string, logger?: { log?: (...args: unknown[]) => void } }} [options]
     */
    constructor(options = {}) {
        this.#root = path.resolve(options.root || DEFAULT_ROOT);
        this.#logger = { log: (options.logger && options.logger.log) || console.log };
    }

    /** @returns {string} */
    get root() {
        return this.#root;
    }

    /**
     * @returns {string}
     */
    defaultInstallerPath() {
        return path.join(this.#root, "website", "downloads", "2 Password Setup.exe");
    }

    /**
     * @param {string[]} argv Full process.argv-style array (entries before index 2 are ignored).
     * @returns {ParsedArgs | null} null when help was requested.
     */
    parseArgs(argv) {
        const pkg = JSON.parse(fs.readFileSync(path.join(this.#root, "package.json"), "utf8"));
        /** @type {ParsedArgs} */
        const args = {
            owner: "",
            repo: "",
            version: pkg.version,
            installer: this.defaultInstallerPath(),
            out: path.join(this.#root, "winget-manifests"),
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
                this.#logger.log(USAGE);
                return null;
            } else {
                throw new Error(`Unknown argument: ${arg}`);
            }
        }
        if (!args.owner || !args.repo) {
            const envRepo = args.repoFull || process.env.GITHUB_REPOSITORY;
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

    /**
     * Generates manifests and returns their details. Can be called programmatically
     * (for example by scripts/winget-install-local.mjs).
     *
     * @param {ManifestOptions} [options]
     * @returns {ManifestResult}
     */
    generateManifests(options = {}) {
        const pkg = JSON.parse(fs.readFileSync(path.join(this.#root, "package.json"), "utf8"));
        const version = options.version || pkg.version;
        const owner = options.owner || "GoCraft-sketch";
        const repo = options.repo || "2-Password";
        const installer = options.installer || this.defaultInstallerPath();
        const out = options.out || path.join(this.#root, "winget-manifests");
        if (!fs.existsSync(installer)) {
            throw new Error(`Installer not found: ${installer}`);
        }

        const repoUrl = `https://github.com/${owner}/${repo}`;
        const releaseUrl = `${repoUrl}/releases/download/v${version}`;
        const installerName = `2-Password-Setup-${version}.exe`;
        const installerUrl = options.installerUrl || `${releaseUrl}/${installerName}`;
        const installerSha = sha256(installer);
        const licenseUrl = `${repoUrl}/blob/main/LICENSE`;

        /** @param {"version" | "installer" | "defaultLocale"} type */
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
            `Copyright: Copyright c 2026 Abdo`,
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

    /**
     * Runs the CLI: parses arguments, generates manifests, and logs a summary.
     *
     * @param {string[]} argv
     * @returns {void}
     */
    runCli(argv) {
        const args = this.parseArgs(argv);
        if (!args) return;
        const result = this.generateManifests(args);
        this.#logger.log(`WinGet manifests generated for ${PACKAGE_IDENTIFIER} ${result.version}`);
        this.#logger.log(`Installer: ${result.installerUrl}`);
        this.#logger.log(`SHA-256:   ${result.installerSha}`);
        this.#logger.log(`Output:    ${result.dir}`);
        this.#logger.log('Validate with:  winget validate --manifest "' + result.dir + '"');
    }
}

/** Default builder bound to the repository root (used by the thin CLI wrapper). */
export const defaultManifestBuilder = new WinGetManifestBuilder();

/**
 * @param {ManifestOptions} [options]
 * @returns {ManifestResult}
 */
export function generateManifests(options) {
    return defaultManifestBuilder.generateManifests(options);
}
