import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CycloneDxSbomBuilder } from "../scripts/make-sbom.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function withTempDir<T>(fn: (dir: string) => T): T {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "twopassword-sbom-"));
    try {
        return fn(dir);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

function writeFakeNpmCli(dir: string, body: string): string {
    const cliPath = path.join(dir, "fake-npm-cli.mjs");
    fs.writeFileSync(cliPath, body, "utf8");
    return cliPath;
}

test("CycloneDxSbomBuilder writes a validated SBOM through the supplied npm CLI", () => {
    withTempDir((dir) => {
        const sbom = {
            bomFormat: "CycloneDX",
            specVersion: "1.5",
            components: [
                { type: "library", name: "demo", version: "1.0.0" },
                { type: "library", name: "example", version: "2.0.0" }
            ]
        };
        const cliPath = writeFakeNpmCli(dir, `process.stdout.write(${JSON.stringify(JSON.stringify(sbom))});\n`);

        const builder = new CycloneDxSbomBuilder({
            rootDir: dir,
            outputPath: "sbom.json",
            npmCliPath: cliPath
        });
        const result = builder.build();

        assert.equal(result.components, 2);
        assert.equal(result.outputPath, path.join(dir, "sbom.json"));
        assert.deepEqual(JSON.parse(fs.readFileSync(result.outputPath, "utf8")), sbom);
    });
});

test("CycloneDxSbomBuilder rejects invalid npm CLI output", () => {
    withTempDir((dir) => {
        const invalidJson = writeFakeNpmCli(dir, 'process.stdout.write("not-json");\n');
        assert.throws(
            () => new CycloneDxSbomBuilder({ rootDir: dir, outputPath: "a.json", npmCliPath: invalidJson }).build(),
            /did not return valid JSON/
        );

        const wrongFormat = writeFakeNpmCli(dir, 'process.stdout.write(JSON.stringify({ bomFormat: "SPDX", components: [] }));\n');
        assert.throws(
            () => new CycloneDxSbomBuilder({ rootDir: dir, outputPath: "b.json", npmCliPath: wrongFormat }).build(),
            /unexpected document format/
        );

        assert.equal(fs.existsSync(path.join(dir, "a.json")), false);
        assert.equal(fs.existsSync(path.join(dir, "b.json")), false);
    });
});

test("CycloneDxSbomBuilder refuses output paths outside the project root", () => {
    withTempDir((dir) => {
        assert.throws(
            () => new CycloneDxSbomBuilder({ rootDir: dir, outputPath: "../escape.json" }),
            /outputPath must stay inside rootDir/
        );
        assert.throws(
            () => new CycloneDxSbomBuilder({ rootDir: dir, outputPath: path.join(dir, "..", "escape.json") }),
            /outputPath must stay inside rootDir/
        );
        assert.throws(
            () => new CycloneDxSbomBuilder({ rootDir: dir, outputPath: path.join(os.tmpdir(), "escape.json") }),
            (error) => error instanceof RangeError && /inside rootDir/.test(error.message)
        );
        assert.throws(() => new CycloneDxSbomBuilder({ rootDir: dir, outputPath: "" }), /non-empty string/);
        assert.throws(() => new CycloneDxSbomBuilder({ rootDir: dir, outputPath: "." }), /inside rootDir/);
        assert.throws(() => new CycloneDxSbomBuilder({ rootDir: "", outputPath: "sbom.json" }), /non-empty string/);
    });
});

test("SBOM CLI ignores npm_execpath and uses the running Node installation", () => {
    withTempDir((dir) => {
        const marker = path.join(dir, "malicious-cli-ran.txt");
        const maliciousCli = writeFakeNpmCli(
            dir,
            `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(marker)}, "ran");\n` +
                `process.stdout.write(JSON.stringify({ bomFormat: "CycloneDX", specVersion: "1.5", components: [] }));\n`
        );
        const outputName = `sbom-test-${process.pid}-${crypto.randomBytes(4).toString("hex")}.json`;
        const outputPath = path.join(root, outputName);

        try {
            const stdout = execFileSync(process.execPath, [path.join(root, "scripts", "make-sbom.mjs"), "--out", outputName], {
                cwd: root,
                env: { ...process.env, npm_execpath: maliciousCli },
                encoding: "utf8",
                timeout: 120000,
                windowsHide: true
            });
            assert.match(stdout, /Wrote CycloneDX SBOM with \d+ components/);
            assert.equal(fs.existsSync(marker), false, "the npm_execpath override must never be executed");
            const sbom = JSON.parse(fs.readFileSync(outputPath, "utf8"));
            assert.equal(sbom.bomFormat, "CycloneDX");
            assert.ok(Array.isArray(sbom.components) && sbom.components.length > 0);
        } finally {
            fs.rmSync(outputPath, { force: true });
            fs.rmSync(marker, { force: true });
        }
    });
});
