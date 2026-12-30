import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

import { ChecksumService, formatSize, sha256File, writeChecksumFiles } from "../build/checksum-service.mjs";
import { PortableZipBuilder, crc32Update } from "../build/portable-zip-builder.mjs";
import {
    DEFAULT_INSTALLER,
    PACKAGE_IDENTIFIER,
    PUBLISHER,
    WinGetManifestBuilder,
    generateManifests
} from "../build/winget-manifest-builder.mjs";
import { RULES, SiteAssembler, parseArgs as parseSiteArgs, syncSizeLabels } from "../build/site-assembler.mjs";

// Thin wrappers keep their historical exports for scripts and tests.
import * as checksumsWrapper from "../scripts/checksums.mjs";
import * as assembleSiteWrapper from "../scripts/assemble-site.mjs";
import * as portableZipsWrapper from "../scripts/make-portable-zips.mjs";
import * as wingetWrapper from "../scripts/winget-manifests.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempDir(prefix: string) {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sha256Upper(content: crypto.BinaryLike) {
    return crypto.createHash("sha256").update(content).digest("hex").toUpperCase();
}

test("module facades keep every legacy script export pointing at the build classes", async () => {
    assert.equal(checksumsWrapper.formatSize, formatSize);
    assert.equal(checksumsWrapper.sha256File, sha256File);
    assert.equal(checksumsWrapper.writeChecksumFiles, writeChecksumFiles);
    assert.equal(checksumsWrapper.ChecksumService, ChecksumService);
    assert.equal(checksumsWrapper.listDownloads, (await import("../build/checksum-service.mjs")).listDownloads);
    assert.ok(checksumsWrapper.CHECKSUM_METADATA_FILES.has("SHA256SUMS.txt"));

    assert.equal(assembleSiteWrapper.syncSizeLabels, syncSizeLabels);
    assert.equal(assembleSiteWrapper.SiteAssembler, SiteAssembler);
    assert.equal(assembleSiteWrapper.RULES, RULES);
    assert.equal(assembleSiteWrapper.parseArgs, parseSiteArgs);

    assert.equal(portableZipsWrapper.PortableZipBuilder, PortableZipBuilder);
    assert.equal(portableZipsWrapper.crc32Update, crc32Update);

    assert.equal(wingetWrapper.generateManifests, generateManifests);
    assert.equal(wingetWrapper.WinGetManifestBuilder, WinGetManifestBuilder);
    assert.equal(wingetWrapper.PUBLISHER, PUBLISHER);
    assert.equal(wingetWrapper.PACKAGE_IDENTIFIER, PACKAGE_IDENTIFIER);
    assert.equal(wingetWrapper.DEFAULT_INSTALLER, DEFAULT_INSTALLER);
});

test("ChecksumService formats sizes, hashes files, and writes deterministic checksum metadata", async () => {
    assert.equal(ChecksumService.formatSize(0), "0 B");
    assert.equal(ChecksumService.formatSize(1023), "1023 B");
    assert.equal(ChecksumService.formatSize(1024), "1 KB");
    assert.equal(ChecksumService.formatSize(1536), "2 KB");
    assert.equal(ChecksumService.formatSize(1024 * 1024), "1 MB");
    assert.equal(formatSize(5 * 1024 * 1024), "5 MB");

    const root = tempDir("twopassword-checksum-");
    try {
        const downloads = path.join(root, "downloads");
        fs.mkdirSync(downloads);
        const alpha = Buffer.from("alpha-content");
        const beta = Buffer.from("beta-content-longer");
        fs.writeFileSync(path.join(downloads, "b-Tool.exe"), beta);
        fs.writeFileSync(path.join(downloads, "A-Tool.exe"), alpha);
        fs.writeFileSync(path.join(downloads, "notes.txt"), "kept");
        fs.writeFileSync(path.join(downloads, "SHA256SUMS.txt"), "stale");
        fs.writeFileSync(path.join(downloads, "downloads.json"), "{}");
        fs.writeFileSync(path.join(downloads, ".gitkeep"), "");

        const service = new ChecksumService({ root });
        assert.equal(service.root, root);
        assert.equal(service.formatSize(2048), "2 KB");
        assert.equal(await service.sha256File(path.join(downloads, "A-Tool.exe")), sha256Upper(alpha));

        const list = await service.writeChecksumFiles(downloads);
        assert.deepEqual(
            list.map((item) => item.name),
            ["A-Tool.exe", "b-Tool.exe", "notes.txt"]
        );
        assert.equal(list[0].sha256, sha256Upper(alpha));
        assert.equal(list[0].bytes, alpha.length);
        assert.equal(list[0].size, service.formatSize(alpha.length));

        const sums = fs.readFileSync(path.join(downloads, "SHA256SUMS.txt"), "utf8");
        assert.equal(
            sums,
            `${sha256Upper(alpha)}  A-Tool.exe\n${sha256Upper(beta)}  b-Tool.exe\n${sha256Upper(Buffer.from("kept"))}  notes.txt\n`
        );
        const metadata = JSON.parse(fs.readFileSync(path.join(downloads, "downloads.json"), "utf8"));
        assert.equal(metadata.generatedBy, "scripts/checksums.mjs");
        assert.deepEqual(metadata.files, list);
        assert.ok(fs.readFileSync(path.join(downloads, "downloads.json"), "utf8").endsWith("\n"));

        // Re-running over its own metadata output is stable.
        const again = await service.writeChecksumFiles(downloads);
        assert.deepEqual(again, list);

        // The service refuses directories outside its configured repository root.
        const outside = tempDir("twopassword-outside-");
        try {
            await assert.rejects(() => service.listDownloads(outside), /must stay inside the repository/);
            await assert.rejects(() => service.writeChecksumFiles(outside), /must stay inside the repository/);
            await assert.rejects(() => service.listDownloads(root), /must stay inside the repository/);
            const nested = path.join(outside, "repo-sibling");
            fs.mkdirSync(nested);
            await assert.rejects(() => new ChecksumService({ root }).listDownloads(nested), /must stay inside the repository/);
        } finally {
            fs.rmSync(outside, { recursive: true, force: true });
        }
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

/** Minimal non-ZIP64 reader used to verify the archives produced by PortableZipBuilder. */
function readZipEntries(buffer: Buffer) {
    let eocd = -1;
    for (let i = buffer.length - 22; i >= 0; i--) {
        if (buffer.readUInt32LE(i) === 0x06054b50) {
            eocd = i;
            break;
        }
    }
    assert.notEqual(eocd, -1, "end of central directory record not found");
    const entries = buffer.readUInt16LE(eocd + 10);
    assert.equal(buffer.readUInt16LE(eocd + 8), entries);
    const cdSize = buffer.readUInt32LE(eocd + 12);
    const cdOffset = buffer.readUInt32LE(eocd + 16);
    assert.equal(cdOffset + cdSize, eocd);

    const result: Array<{ name: string; method: number; content: Buffer }> = [];
    let p = cdOffset;
    for (let i = 0; i < entries; i++) {
        assert.equal(buffer.readUInt32LE(p), 0x02014b50, "central directory signature");
        const method = buffer.readUInt16LE(p + 10);
        const crc = buffer.readUInt32LE(p + 16);
        const compSize = buffer.readUInt32LE(p + 20);
        const uncompSize = buffer.readUInt32LE(p + 24);
        const nameLen = buffer.readUInt16LE(p + 28);
        const extraLen = buffer.readUInt16LE(p + 30);
        const commentLen = buffer.readUInt16LE(p + 32);
        const localOffset = buffer.readUInt32LE(p + 42);
        const name = buffer.toString("utf8", p + 46, p + 46 + nameLen);

        assert.equal(buffer.readUInt32LE(localOffset), 0x04034b50, "local header signature");
        assert.equal(buffer.readUInt16LE(localOffset + 8), method);
        const localNameLen = buffer.readUInt16LE(localOffset + 26);
        const localExtraLen = buffer.readUInt16LE(localOffset + 28);
        assert.equal(buffer.toString("utf8", localOffset + 30, localOffset + 30 + localNameLen), name);
        const dataStart = localOffset + 30 + localNameLen + localExtraLen;
        const data = buffer.subarray(dataStart, dataStart + compSize);
        const content = method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data);
        assert.equal(content.length, uncompSize);
        assert.equal(crc32Update(content), crc);
        result.push({ name, method, content });
        p += 46 + nameLen + extraLen + commentLen;
    }
    return result;
}

test("PortableZipBuilder writes a directly runnable modern Windows ZIP", async () => {
    const root = tempDir("twopassword-zip-");
    try {
        fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ version: "9.9.9" }));
        const logs: string[] = [];
        const builder = new PortableZipBuilder({ root, logger: { log: (...args) => logs.push(args.join(" ")) } });
        assert.equal(builder.root, root);
        assert.equal(builder.version, "9.9.9");
        const targets = builder.getTargets();
        assert.equal(targets.length, 1);
        assert.equal(targets[0].key, "modern");
        assert.equal(targets[0].src, path.join(root, "dist", "win-modern", "win-unpacked"));
        assert.equal(targets[0].out, path.join(root, "dist", "win-modern", "2-Password-9.9.9-win-x64.zip"));

        // Missing win-unpacked yields no output rather than throwing.
        assert.deepEqual(await builder.buildAll(), { built: 0, outputs: [] });
        assert.match(logs.at(-1)!, /skip modern: not found/);

        // Missing executable is an error.
        const src = targets[0].src;
        fs.mkdirSync(path.join(src, "resources"), { recursive: true });
        fs.mkdirSync(path.join(src, "locales"), { recursive: true });
        fs.writeFileSync(path.join(src, "resources", "app.txt"), "resources payload\n".repeat(200));
        fs.writeFileSync(path.join(src, "locales", "en-US.pak"), Buffer.from([0, 1, 2, 3, 4]));
        await assert.rejects(() => builder.buildZip(targets[0]), /2 Password\.exe not found/);

        const exeContent = Buffer.from("MZ fake executable ".repeat(500));
        fs.mkdirSync(src, { recursive: true });
        fs.writeFileSync(path.join(src, "2 Password.exe"), exeContent);
        fs.rmSync(path.join(src, "locales"), { recursive: true, force: true });
        fs.writeFileSync(path.join(src, "empty.bin"), Buffer.alloc(0));

        assert.equal(builder.parseOnly(["--only", "modern"]), "modern");
        assert.equal(builder.parseOnly([]), null);
        assert.throws(() => builder.parseOnly(["--only", "legacy"]), /Unknown --only value: legacy/);

        const { built, outputs } = await builder.buildAll("modern");
        assert.equal(built, 1);
        assert.deepEqual(outputs, [targets[0].out]);
        assert.match(logs.at(-1)!, /2-Password-9\.9\.9-win-x64\.zip\s+\(3 files,/);

        const archive = fs.readFileSync(targets[0].out);
        const entries = readZipEntries(archive);
        assert.deepEqual(
            entries.map((entry) => entry.name),
            ["2 Password.exe", "empty.bin", "resources/app.txt"]
        );
        assert.equal(entries[0].method, 8, "files must be deflated");
        assert.deepEqual(entries[0].content, exeContent);
        assert.deepEqual(entries[1].content, Buffer.alloc(0));
        assert.equal(entries[2].content.toString("utf8"), "resources payload\n".repeat(200));
        // UTF-8 name flag (bit 11) is set on local headers.
        assert.equal(archive.readUInt16LE(6) & 0x0800, 0x0800);

        // CRC-32 matches the standard check value for "123456789".
        assert.equal(crc32Update(Buffer.from("123456789")), 0xcbf43926);

        // Rebuilds overwrite a previous archive cleanly.
        const second = await builder.buildAll();
        assert.equal(second.built, 1);
        assert.deepEqual(
            readZipEntries(fs.readFileSync(targets[0].out)).map((entry) => entry.name),
            entries.map((entry) => entry.name)
        );
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test("WinGetManifestBuilder parses CLI arguments and generates the three manifests", () => {
    assert.equal(PUBLISHER, "Abdo");
    assert.equal(PACKAGE_IDENTIFIER, "Abdo.TwoPassword");
    assert.equal(DEFAULT_INSTALLER, path.join(repoRoot, "website", "downloads", "2 Password Setup.exe"));

    const root = tempDir("twopassword-winget-");
    const savedRepoEnv = process.env.GITHUB_REPOSITORY;
    try {
        fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ version: "9.9.9" }));
        const installer = path.join(root, "installer.exe");
        const installerBytes = Buffer.from("installer-payload");
        fs.writeFileSync(installer, installerBytes);
        const out = path.join(root, "out");
        const logs: string[] = [];
        const builder = new WinGetManifestBuilder({ root, logger: { log: (...args) => logs.push(args.join(" ")) } });
        assert.equal(builder.root, root);
        assert.equal(builder.defaultInstallerPath(), path.join(root, "website", "downloads", "2 Password Setup.exe"));

        const parsed = builder.parseArgs([
            "node",
            "scripts/winget-manifests.mjs",
            "--owner",
            "octocat",
            "--repo",
            "demo",
            "--version",
            "1.2.3",
            "--installer",
            installer,
            "--installer-url",
            "https://example.invalid/2-Password-Setup-1.2.3.exe",
            "--out",
            out
        ]);
        assert.ok(parsed);
        assert.equal(parsed.owner, "octocat");
        assert.equal(parsed.repo, "demo");
        assert.equal(parsed.version, "1.2.3");
        assert.equal(parsed.installer, path.resolve(installer));
        assert.equal(parsed.installerUrl, "https://example.invalid/2-Password-Setup-1.2.3.exe");
        assert.equal(parsed.out, path.resolve(out));

        // --repo-full supplies owner/repo when flags are omitted and wins over the environment.
        delete process.env.GITHUB_REPOSITORY;
        process.env.GITHUB_REPOSITORY = "env-owner/env-repo";
        const repoFullParsed = builder.parseArgs(["node", "s", "--repo-full", "acme/tool"]);
        assert.ok(repoFullParsed);
        assert.deepEqual([repoFullParsed.owner, repoFullParsed.repo], ["acme", "tool"]);
        process.env.GITHUB_REPOSITORY = "env-owner/env-repo";
        const envParsed = builder.parseArgs(["node", "s", "--installer-url", "https://example.invalid/setup.exe"]);
        assert.ok(envParsed);
        assert.equal(envParsed.owner, "env-owner");
        assert.equal(envParsed.repo, "env-repo");
        delete process.env.GITHUB_REPOSITORY;
        const urlOnly = builder.parseArgs(["node", "s", "--installer-url", "https://example.invalid/setup.exe"]);
        assert.ok(urlOnly);
        assert.equal(urlOnly.owner, "GoCraft-sketch");
        assert.equal(urlOnly.repo, "2-Password");

        assert.equal(builder.parseArgs(["node", "s", "--help"]), null);
        assert.match(logs.at(-1)!, /^Usage: node scripts\/winget-manifests\.mjs/);
        assert.throws(() => builder.parseArgs(["node", "s", "--bogus"]), /Unknown argument: --bogus/);
        assert.throws(() => builder.parseArgs(["node", "s", "--owner", "a b", "--repo", "demo"]), /valid GitHub owner and repo/);
        assert.throws(() => builder.parseArgs(["node", "s", "--owner", "a/b", "--repo", "demo"]), /valid GitHub owner and repo/);

        const result = builder.generateManifests({
            owner: "GoCraft-sketch",
            repo: "2-Password",
            version: "1.2.3",
            installer,
            out
        });
        assert.equal(result.version, "1.2.3");
        assert.equal(
            result.installerUrl,
            "https://github.com/GoCraft-sketch/2-Password/releases/download/v1.2.3/2-Password-Setup-1.2.3.exe"
        );
        assert.equal(result.installerSha, sha256Upper(installerBytes));
        const dir = path.join(out, "manifests", "a", "Abdo", "TwoPassword", "1.2.3");
        assert.equal(result.dir, dir);
        assert.ok(fs.existsSync(path.join(dir, "Abdo.TwoPassword.yaml")));
        assert.ok(fs.existsSync(path.join(dir, "Abdo.TwoPassword.installer.yaml")));
        assert.ok(fs.existsSync(path.join(dir, "Abdo.TwoPassword.locale.en-US.yaml")));

        const versionYaml = fs.readFileSync(path.join(dir, "Abdo.TwoPassword.yaml"), "utf8");
        const installerYaml = fs.readFileSync(path.join(dir, "Abdo.TwoPassword.installer.yaml"), "utf8");
        const localeYaml = fs.readFileSync(path.join(dir, "Abdo.TwoPassword.locale.en-US.yaml"), "utf8");
        assert.match(
            versionYaml,
            /^# yaml-language-server: \$schema=https:\/\/aka\.ms\/winget-manifest\.version\.1\.10\.0\.schema\.json$/m
        );
        assert.match(versionYaml, /^PackageIdentifier: Abdo\.TwoPassword$/m);
        assert.match(versionYaml, /^PackageVersion: 1\.2\.3$/m);
        assert.match(versionYaml, /^ManifestType: version$/m);
        assert.match(installerYaml, /^InstallerType: nullsoft$/m);
        assert.match(installerYaml, /^Scope: user$/m);
        assert.match(installerYaml, new RegExp(`^    InstallerSha256: ${result.installerSha}$`, "m"));
        assert.match(installerYaml, new RegExp(`^    InstallerUrl: ${result.installerUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
        assert.match(localeYaml, /^Publisher: Abdo$/m);
        assert.match(localeYaml, /^License: MIT$/m);
        assert.match(localeYaml, /^ManifestType: defaultLocale$/m);
        assert.match(localeYaml, /\|-/);

        assert.throws(() => builder.generateManifests({ installer: path.join(root, "missing.exe"), out }), /Installer not found/);

        logs.length = 0;
        builder.runCli([
            "node",
            "scripts/winget-manifests.mjs",
            "--owner",
            "octocat",
            "--repo",
            "demo",
            "--version",
            "2.0.0",
            "--installer",
            installer,
            "--out",
            out
        ]);
        assert.ok(fs.existsSync(path.join(out, "manifests", "a", "Abdo", "TwoPassword", "2.0.0", "Abdo.TwoPassword.installer.yaml")));
        assert.ok(logs.some((line) => /WinGet manifests generated for Abdo\.TwoPassword 2\.0\.0/.test(line)));
        assert.ok(logs.some((line) => /^SHA-256:\s+[0-9A-F]{64}$/.test(line)));
        assert.ok(logs.some((line) => /winget validate --manifest/.test(line)));
    } finally {
        if (savedRepoEnv === undefined) delete process.env.GITHUB_REPOSITORY;
        else process.env.GITHUB_REPOSITORY = savedRepoEnv;
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test("syncSizeLabels refreshes profile data, buttons, cards and FAQ sizes", () => {
    const files = [
        { name: "2 Password Setup.exe", bytes: 100, size: "111 MB", sha256: "A" },
        { name: "2-Password-Portable.exe", bytes: 100, size: "88 MB", sha256: "B" },
        { name: "2-Password-Linux-amd64.deb", bytes: 100, size: "12 MB", sha256: "C" },
        { name: "2-Password-Linux-x86_64.AppImage", bytes: 100, size: "77 MB", sha256: "D" },
        { name: "2-Password-Linux-x64.tar.gz", bytes: 100, size: "33 MB", sha256: "E" }
    ];
    const html = [
        '<strong id="cardSize">109 MB</strong>',
        "<a>Direct download \u2022 109 MB</a>",
        'The installer is about <bdi dir="ltr">109 MB</bdi>, the portable build about <bdi dir="ltr">87 MB</bdi>.',
        "Crostini \u2022 11 MB | Most distributions \u2022 71 MB | General package \u2022 30 MB | Unknown \u2022 5 MB",
        "2 Password Setup.exe \u2022 109 MB",
        "2-Password-Portable.exe \u2022 87 MB",
        "const PROFILES = [",
        "    {",
        '        file: "2 Password Setup.exe",',
        '        heroSub: "Windows \u2022 109 MB",',
        '        cardSize: "109 MB",',
        '        ctaSub: "109 MB"',
        "    },",
        "    {",
        '        file: "2-Password-Portable.exe",',
        '        heroSub: "Portable \u2022 87 MB"',
        "    }",
        "];"
    ].join("\n");

    const output = syncSizeLabels(html, files);
    assert.match(output, /<strong id="cardSize">111 MB<\/strong>/);
    assert.match(output, /Direct download \u2022 111 MB/);
    assert.match(output, /The installer is about <bdi dir="ltr">111 MB<\/bdi>, the portable build about <bdi dir="ltr">88 MB<\/bdi>\./);
    assert.match(output, /Crostini \u2022 12 MB \| Most distributions \u2022 77 MB \| General package \u2022 33 MB \| Unknown \u2022 5 MB/);
    assert.match(output, /2 Password Setup\.exe \u2022 111 MB/);
    assert.match(output, /2-Password-Portable\.exe \u2022 88 MB/);
    assert.match(output, /heroSub: "Windows \u2022 111 MB",\n\s+cardSize: "111 MB",\n\s+ctaSub: "111 MB"/);
    assert.match(output, /heroSub: "Portable \u2022 88 MB"/);

    // Unknown files or empty input never corrupt the page.
    assert.equal(syncSizeLabels("<p>unchanged</p>", []), "<p>unchanged</p>");
    assert.equal(syncSizeLabels("<p>unchanged</p>", null), "<p>unchanged</p>");
});

test("SiteAssembler copies artifacts, writes checksums, and refreshes both landing pages", async () => {
    const root = tempDir("twopassword-site-");
    try {
        const site = path.join(root, "website");
        const artifacts = path.join(root, "dist");
        const downloads = path.join(site, "downloads");
        fs.mkdirSync(downloads, { recursive: true });
        fs.mkdirSync(artifacts, { recursive: true });

        const page = [
            "<html><head></head><body>",
            '<strong id="cardSize">100 MB</strong>',
            "<a>Direct download \u2022 100 MB</a>",
            "2 Password Setup.exe \u2022 100 MB",
            "<!-- CHECKSUMS:START -->old<!-- CHECKSUMS:END -->",
            "</body></html>"
        ].join("\n");
        fs.writeFileSync(path.join(site, "index.html"), page);
        fs.writeFileSync(path.join(site, "download.html"), page);
        fs.writeFileSync(path.join(site, "about.html"), "static page");
        fs.writeFileSync(path.join(downloads, "stale-old-artifact.exe"), "old");
        fs.writeFileSync(path.join(downloads, ".gitkeep"), "");
        fs.writeFileSync(path.join(downloads, "SHA256SUMS.txt"), "old sums");

        const requiredArtifacts = {
            "2-Password-Setup-9.8.0.exe": "older installer",
            "2-Password-Setup-9.9.9.exe": "latest installer",
            "2-Password-Portable-9.9.9.exe": "portable exe",
            "2-Password-9.9.9-win-x64.zip": "portable zip",
            "2-Password-9.9.9-linux-x86_64.AppImage": "appimage",
            "2-Password-9.9.9-linux-amd64.deb": "deb",
            "2-Password-9.9.9-linux-x86_64.rpm": "rpm",
            "2-Password-9.9.9-linux-x64.pkg.tar.xz": "pkg",
            "2-Password-9.9.9-linux-x64.tar.gz": "tarball"
        };
        for (const [name, content] of Object.entries(requiredArtifacts)) {
            fs.writeFileSync(path.join(artifacts, name), content);
        }
        // Optional artifacts are collected when present; unrelated files are ignored.
        fs.writeFileSync(path.join(artifacts, "2-Password-9.9.9-linux-x86_64.flatpak"), "flatpak");
        fs.writeFileSync(path.join(artifacts, "random.log"), "ignored");

        const logs: string[] = [];
        const assembler = new SiteAssembler({ root, logger: { log: (...args) => logs.push(args.join(" ")) } });
        assert.equal(assembler.root, root);

        const parsed = parseSiteArgs(["node", "scripts/assemble-site.mjs", "--artifacts", artifacts, "--site", site], root, {
            log: (line: unknown) => {
                logs.push(String(line));
            }
        });
        assert.ok(parsed);
        assert.equal(parsed.strict, false);
        assert.equal(parsed.out, null);
        assert.deepEqual(parsed.artifacts, [artifacts]);
        assert.equal(
            parseSiteArgs(["node", "s", "--help"], root, {
                log: (line: unknown) => {
                    logs.push(String(line));
                }
            }),
            null
        );
        assert.equal(logs.at(-1)?.startsWith("Usage: node scripts/assemble-site.mjs"), true);
        assert.throws(() => parseSiteArgs(["node", "s", "--nope"], root, { log: () => {} }), /Unknown argument: --nope/);
        const strictArgs = assembler.parseArgs(["node", "s", "--strict"]);
        assert.ok(strictArgs);
        assert.equal(strictArgs.strict, true);

        const summary = await assembler.assemble({ artifacts: [artifacts], site, out: null, strict: false });
        assert.equal(summary.siteRoot, site);
        assert.equal(summary.updatedPages, 2);
        assert.equal(summary.sizeUpdatedPages, 2);
        assert.equal(summary.artifacts.length, 1);

        const names = summary.files.map((item) => item.name);
        assert.ok(names.includes("2 Password Setup.exe"));
        assert.ok(names.includes("2 Password.exe"));
        assert.ok(names.includes("2-Password-Portable.exe"));
        assert.ok(names.includes("2-Password-Portable.zip"));
        assert.ok(names.includes("2-Password-Linux-x86_64.flatpak"));
        assert.equal(names.includes("stale-old-artifact.exe"), false);

        // Latest version wins, the portable EXE name is a copy of Setup.exe, and stale files are removed.
        assert.equal(fs.readFileSync(path.join(downloads, "2 Password Setup.exe"), "utf8"), "latest installer");
        assert.equal(fs.readFileSync(path.join(downloads, "2 Password.exe"), "utf8"), "latest installer");
        assert.equal(fs.existsSync(path.join(downloads, "stale-old-artifact.exe")), false);
        assert.ok(fs.existsSync(path.join(downloads, ".gitkeep")));

        const setupEntry = summary.files.find((item) => item.name === "2 Password Setup.exe");
        assert.ok(setupEntry);
        assert.equal(setupEntry.sha256, sha256Upper(Buffer.from("latest installer")));
        assert.ok(fs.readFileSync(path.join(downloads, "SHA256SUMS.txt"), "utf8").includes(`${setupEntry.sha256}  2 Password Setup.exe`));
        const metadata = JSON.parse(fs.readFileSync(path.join(downloads, "downloads.json"), "utf8"));
        assert.equal(metadata.generatedBy, "scripts/checksums.mjs");
        assert.deepEqual(metadata.files, summary.files);

        const updatedIndex = fs.readFileSync(path.join(site, "index.html"), "utf8");
        const updatedDownload = fs.readFileSync(path.join(site, "download.html"), "utf8");
        for (const html of [updatedIndex, updatedDownload]) {
            assert.ok(html.includes(`<strong id="cardSize">${setupEntry.size}</strong>`));
            assert.ok(html.includes(`2 Password Setup.exe \u2022 ${setupEntry.size}`));
            assert.ok(html.includes(setupEntry.sha256));
            assert.ok(html.includes("checksum-row"));
            assert.equal(html.includes("old<!--"), false);
        }
        assert.equal(fs.readFileSync(path.join(site, "about.html"), "utf8"), "static page");
        assert.deepEqual(summary.missingOptional.includes("2-Password-Linux-arm64.AppImage"), true);
        assert.equal(summary.missingOptional.includes("2-Password-Linux-x86_64.flatpak"), false);

        // --out builds a standalone deploy directory without mutating the source site.
        const out = path.join(root, "_site");
        const outSummary = await assembler.assemble({ artifacts: [artifacts], site, out, strict: false });
        assert.equal(outSummary.siteRoot, out);
        assert.equal(fs.existsSync(path.join(out, "about.html")), true);
        assert.equal(fs.existsSync(path.join(out, "downloads", "2 Password Setup.exe")), true);
        assert.ok(fs.readFileSync(path.join(out, "downloads", "SHA256SUMS.txt"), "utf8").includes(setupEntry.sha256));

        // --strict fails when a required artifact is missing, and an absent site is an error.
        const partial = path.join(root, "partial");
        fs.mkdirSync(partial);
        fs.writeFileSync(path.join(partial, "2-Password-Setup-9.9.9.exe"), "only setup");
        await assert.rejects(
            () => assembler.assemble({ artifacts: [partial], site, out: null, strict: true }),
            /Missing required artifact/
        );
        await assert.rejects(
            () => assembler.assemble({ artifacts: [artifacts], site: path.join(root, "missing-site"), out: null, strict: false }),
            /Site directory not found/
        );
        await assert.rejects(() => assembler.assemble({ artifacts: [], site, out: null, strict: false }), /Artifacts directory not found/);

        logs.length = 0;
        await assembler.runCli(["node", "scripts/assemble-site.mjs", "--artifacts", artifacts, "--site", site]);
        assert.ok(logs.some((line) => line.startsWith("Downloaded files:")));
        assert.ok(logs.some((line) => line.startsWith("Optional artifacts not built here")));
        assert.ok(logs.some((line) => line.includes("2 Password Setup.exe") && line.includes(setupEntry.sha256)));

        const helpLogs = [];
        await new SiteAssembler({ root, logger: { log: (line) => helpLogs.push(line) } }).runCli(["node", "s", "--help"]);
        assert.equal(helpLogs.length, 1);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
