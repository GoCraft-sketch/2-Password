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

export interface SbomBuilderOptions {
    rootDir: string;
    outputPath?: string;
    npmCliPath?: string | null;
}

export class CycloneDxSbomBuilder {
    #rootDir: string;
    #outputPath: string;
    #npmCliPath: string | null;

    constructor({ rootDir, outputPath = "sbom.cdx.json", npmCliPath }: SbomBuilderOptions) {
        if (typeof rootDir !== "string" || rootDir.trim().length === 0) {
            throw new TypeError("rootDir must be a non-empty string");
        }
        if (typeof outputPath !== "string" || outputPath.trim().length === 0) {
            throw new TypeError("outputPath must be a non-empty string");
        }
        this.#rootDir = path.resolve(rootDir);

        // Keep generated reports inside the project tree even if a caller passes an absolute
        // or traversal path through --out.
        const resolvedOutput = path.resolve(this.#rootDir, outputPath);
        const relativeOutput = path.relative(this.#rootDir, resolvedOutput);
        if (
            relativeOutput.length === 0 ||
            relativeOutput === ".." ||
            relativeOutput.startsWith(`..${path.sep}`) ||
            path.isAbsolute(relativeOutput)
        ) {
            throw new RangeError("outputPath must stay inside rootDir");
        }
        this.#outputPath = resolvedOutput;
        this.#npmCliPath = npmCliPath || CycloneDxSbomBuilder.#discoverNpmCli();
    }

    /**
     * Locates npm's CLI script so npm can be started through the current Node binary without a shell.
     * Only fixed locations relative to the running Node installation (or standard POSIX prefixes) are
     * inspected; environment variables such as npm_execpath are deliberately ignored because they are
     * attacker-controlled in untrusted environments.
     */
    static #discoverNpmCli() {
        const execDir = path.dirname(process.execPath);
        const candidates = [
            path.join(execDir, "node_modules", "npm", "bin", "npm-cli.js"),
            path.join(execDir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
            "/usr/lib/node_modules/npm/bin/npm-cli.js",
            "/usr/local/lib/node_modules/npm/bin/npm-cli.js",
            "/usr/share/node_modules/npm/bin/npm-cli.js"
        ];
        return candidates.find((candidate) => fs.existsSync(candidate)) || null;
    }

    get outputPath(): string {
        return this.#outputPath;
    }

    #runNpmSbom(): string {
        const args = ["sbom", "--sbom-format=cyclonedx", "--sbom-type=application"];
        const command = this.#npmCliPath ? process.execPath : process.platform === "win32" ? "npm.cmd" : "npm";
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

    #parseAndValidate(raw: string): { bomFormat?: unknown; components: unknown[] } {
        let sbom: { bomFormat?: unknown; components?: unknown };
        try {
            sbom = JSON.parse(raw);
        } catch (error) {
            throw new Error(`npm sbom did not return valid JSON: ${error instanceof Error ? error.message : String(error)}`, {
                cause: error
            });
        }
        if (!sbom || sbom.bomFormat !== "CycloneDX" || !Array.isArray(sbom.components)) {
            throw new Error("npm sbom returned an unexpected document format");
        }
        return sbom as { bomFormat?: unknown; components: unknown[] };
    }

    build(): { outputPath: string; components: number } {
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
