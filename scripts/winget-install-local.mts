#!/usr/bin/env node
/**
 * Installs the latest 2 Password build locally through WinGet (without waiting for winget-pkgs publication):
 *   1. Generates a temporary WinGet manifest pointing to the local installer.
 *   2. Starts a local HTTP server on 127.0.0.1 (random port) to serve the installer.
 *   3. Runs: winget install --manifest <dir> --silent ...
 *   4. Stops the server and removes temporary files.
 *
 * One-time requirement (as administrator):
 *   winget settings --enable LocalManifestFiles
 *
 * Usage:
 *   node scripts/winget-install-local.mjs
 *   node scripts/winget-install-local.mjs --installer "C:\\path\\to\\Setup.exe"
 *   node scripts/winget-install-local.mjs -- --force        # pass extra arguments to winget
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { generateManifests, DEFAULT_INSTALLER } from "./winget-manifests.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };

interface LocalInstallArgs {
    installer: string;
    version: string;
    extraWinget: string[];
}

interface InstallerServer {
    server: http.Server;
    port: number;
}

interface WingetResult {
    status: number | null;
    signal: NodeJS.Signals | null;
}

function parseArgs(argv: string[]): LocalInstallArgs {
    const args: LocalInstallArgs = {
        installer: DEFAULT_INSTALLER,
        version: pkg.version,
        extraWinget: []
    };
    for (let i = 2; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--") {
            args.extraWinget = argv.slice(i + 1);
            break;
        }
        if (arg === "--installer" || arg === "--version") {
            const value = argv[i + 1];
            if (typeof value !== "string" || value.length === 0 || value.startsWith("--")) {
                throw new Error(`Missing value for ${arg}`);
            }
            i++;
            if (arg === "--installer") args.installer = path.resolve(value);
            else args.version = value;
        } else if (arg === "--help" || arg === "-h") {
            console.log("Usage: node scripts/winget-install-local.mjs [--installer file] [--version x.y.z] [-- <extra winget args>]");
            process.exit(0);
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    return args;
}

/** Tiny HTTP server that serves only the installer and supports Range requests (which WinGet may use). */
function startInstallerServer(filePath: string): Promise<InstallerServer> {
    const stat = fs.statSync(filePath);
    const name = path.basename(filePath);
    const server = http.createServer((req, res) => {
        let requestPath: string;
        try {
            requestPath = decodeURIComponent((req.url || "/").split("?")[0]);
        } catch (error) {
            res.writeHead(400, { "Content-Type": "text/plain" });
            res.end("Bad request");
            return;
        }
        if (req.method !== "GET" && req.method !== "HEAD") {
            res.writeHead(405, { Allow: "GET, HEAD" });
            res.end();
            return;
        }
        if (requestPath !== "/" + name) {
            res.writeHead(404, { "Content-Type": "text/plain" });
            res.end("Not found");
            return;
        }
        const headers: Record<string, string | number> = {
            "Content-Type": "application/octet-stream",
            "Accept-Ranges": "bytes",
            "Content-Disposition": `attachment; filename="${name}"`
        };
        const range = req.headers.range;
        let start = 0;
        let end = stat.size - 1;
        if (range) {
            const match = /^bytes=(\d*)-(\d*)$/.exec(range);
            if (!match || (match[1] === "" && match[2] === "")) {
                res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
                res.end();
                return;
            }
            if (match[1] === "") {
                start = Math.max(0, stat.size - Number(match[2]));
            } else {
                start = Number(match[1]);
                if (match[2] !== "") end = Math.min(Number(match[2]), stat.size - 1);
            }
            if (start > end || start >= stat.size) {
                res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
                res.end();
                return;
            }
            headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
            headers["Content-Length"] = end - start + 1;
            res.writeHead(206, headers);
        } else {
            headers["Content-Length"] = stat.size;
            res.writeHead(200, headers);
        }
        if (req.method === "HEAD") {
            res.end();
            return;
        }
        const stream = fs.createReadStream(filePath, { start, end });
        stream.on("error", () => res.destroy());
        res.on("close", () => stream.destroy());
        stream.pipe(res);
    });
    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const address = server.address();
            const port = address && typeof address === "object" ? address.port : 0;
            resolve({ server, port });
        });
    });
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv);
    if (!fs.existsSync(args.installer)) {
        throw new Error(`Installer not found: ${args.installer}`);
    }
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "twopassword-winget-"));
    let server: http.Server | undefined;
    try {
        const name = path.basename(args.installer);
        const listening = await startInstallerServer(args.installer);
        server = listening.server;
        const installerUrl = `http://127.0.0.1:${listening.port}/${encodeURIComponent(name)}`;
        const manifest = generateManifests({
            version: args.version,
            installer: args.installer,
            out: tempRoot,
            installerUrl
        });
        console.log(`Installer: ${installerUrl}`);
        console.log(`Manifest:  ${manifest.dir}`);
        console.log(`SHA-256:   ${manifest.installerSha}`);
        console.log("Running: winget install --manifest ...");

        const winget = "winget";
        const wingetArgs = [
            "install",
            "--manifest",
            manifest.dir,
            "--silent",
            "--accept-package-agreements",
            "--accept-source-agreements",
            "--disable-interactivity",
            ...args.extraWinget
        ];
        // Important: spawn is asynchronous (not spawnSync) so the local HTTP server keeps serving the download while winget runs.
        const result = await new Promise<WingetResult>((resolve, reject) => {
            const child = spawn(winget, wingetArgs, { stdio: "inherit" });
            child.once("error", reject);
            child.once("close", (status, signal) => resolve({ status, signal }));
        });
        if (result.status !== 0) {
            process.exitCode = result.status ?? 1;
            console.error(`winget exited with code ${result.status}${result.signal ? ` (signal ${result.signal})` : ""}`);
            console.error("If the error says LocalManifestFiles is disabled, run this once as administrator:");
            console.error("  winget settings --enable LocalManifestFiles");
        } else {
            console.log("WinGet install completed.");
        }
    } finally {
        const runningServer = server;
        if (runningServer) await new Promise<void>((resolve) => runningServer.close(() => resolve()));
        fs.rmSync(tempRoot, { recursive: true, force: true });
    }
}

main().catch((error) => {
    console.error(`winget-install-local failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
});
