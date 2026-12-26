#!/usr/bin/env node
/**
 * Generates a CycloneDX software bill of materials (SBOM) from the installed
 * npm dependency tree using npm's built-in `npm sbom` command.
 *
 * Usage: node scripts/make-sbom.mjs [--out sbom.cdx.json]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export class CycloneDxSbomBuilder {
    #rootDir;
    #outputPath;
    #npmCliPath;

    constructor({ rootDir, outputPath = "sbom.cdx.json", npmCliPath } = {}) {
        if (!rootDir) throw new TypeError("rootDir is required");
        this.#rootDir = path.resolve(rootDir);
        this.#outputPath = path.resolve(this.#rootDir, outputPath);
        this.#npmCliPath = npmCliPath || CycloneDxSbomBuilder.#discoverNpmCli();
    }

    /** Locates npm's CLI script so npm can be started through the current Node binary without a shell. */
    static #discoverNpmCli() {
        const candidates = [
            process.env.npm_execpath,
            path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"),
            path.join(path.dirname(process.execPath), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
            "/usr/lib/node_modules/npm/bin/npm-cli.js",
            "/usr/local/lib/node_modules/npm/bin/npm-cli.js"
        ].filter(Boolean);
        return candidates.find((candidate) => fs.existsSync(candidate)) || null;
    }

    get outputPath() {
        return this.#outputPath;
    }

    #runNpmSbom() {
        const args = ["sbom", "--sbom-format=cyclonedx", "--sbom-type=application"];
        const command = this.#npmCliPath ? process.execPath : (process.platform === "win32" ? "npm.cmd" : "npm");
        const commandArgs = this.#npmCliPath ? [this.#npmCliPath, ...args] : args;

        return execFileSync(command, commandArgs, {
            cwd: this.#rootDir,
            encoding: "utf8",
            maxBuffer: 64 * 1024 * 1024,
            windowsHide: true,
            // npm.cmd needs cmd.exe on Windows when the CLI script could not be located.
            shell: !this.#npmCliPath && process.platform === "win32"
        });
    }

    #parseAndValidate(raw) {
        let sbom;
        try {
            sbom = JSON.parse(raw);
        } catch (error) {
            throw new Error(`npm sbom did not return valid JSON: ${error.message}`, { cause: error });
        }
        if (!sbom || sbom.bomFormat !== "CycloneDX" || !Array.isArray(sbom.components)) {
            throw new Error("npm sbom returned an unexpected document format");
        }
        return sbom;
    }

    build() {
        const sbom = this.#parseAndValidate(this.#runNpmSbom());
        fs.writeFileSync(this.#outputPath, JSON.stringify(sbom, null, 2) + "\n", "utf8");
        return { outputPath: this.#outputPath, components: sbom.components.length };
    }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const outIndex = process.argv.indexOf("--out");
    const outputPath = outIndex !== -1 && process.argv[outIndex + 1] ? process.argv[outIndex + 1] : "sbom.cdx.json";
    const result = new CycloneDxSbomBuilder({ rootDir: root, outputPath }).build();
    console.log(`Wrote CycloneDX SBOM with ${result.components} components → ${path.relative(root, result.outputPath)}`);
}
