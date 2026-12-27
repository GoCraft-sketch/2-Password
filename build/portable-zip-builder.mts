/**
 * Build-layer portable ZIP builder.
 *
 * Compresses the Windows win-unpacked directory into a directly runnable ZIP:
 *   dist/win-modern/win-unpacked  -> dist/win-modern/2-Password-<version>-win-x64.zip
 *
 * The ZIP contains the win-unpacked files directly at the archive root
 * (2 Password.exe + resources/ ...), so the user can extract it and run
 * "2 Password.exe" immediately.
 *
 * We use Node built-in zlib (Deflate, level 6) instead of the electron-builder zip
 * target because the latter uses 7za at maximum compression (-mx=9) and takes tens
 * of minutes per package.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export interface ZipTarget {
    key: string;
    src: string;
    out: string;
}

export interface ZipFileEntry {
    full: string;
    rel: string;
}

interface HeaderFields {
    nameBytes: Buffer;
    method: number;
    time: number;
    date: number;
    crc: number;
    compSize: number;
    uncompSize: number;
}

type CentralHeaderFields = HeaderFields & { localOffset: number };
type AddedFile = HeaderFields & { entry: ZipFileEntry; localOffset: number; endOffset: number };
interface LoggerLike {
    log: (...args: unknown[]) => void;
}

// ---------- CRC-32 ----------
const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

export function crc32Update(buffer: Buffer, previous = 0): number {
    let c = (previous ^ 0xffffffff) >>> 0;
    for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(ms: number): { time: number; date: number } {
    const d = new Date(ms);
    const year = Math.max(1980, d.getFullYear());
    return {
        time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31),
        date: (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31)
    };
}

function writeAll(fd: number, buffer: Buffer, position: number): void {
    let written = 0;
    while (written < buffer.length) {
        written += fs.writeSync(fd, buffer, written, buffer.length - written, position + written);
    }
}

function localHeader({ nameBytes, method, time, date, crc, compSize, uncompSize }: HeaderFields): Buffer {
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); // local file header signature
    header.writeUInt16LE(20, 4); // version needed
    header.writeUInt16LE(0x0800, 6); // UTF-8 names
    header.writeUInt16LE(method, 8);
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(date, 12);
    header.writeUInt32LE(crc >>> 0, 14);
    header.writeUInt32LE(compSize >>> 0, 18);
    header.writeUInt32LE(uncompSize >>> 0, 22);
    header.writeUInt16LE(nameBytes.length, 26);
    header.writeUInt16LE(0, 28); // extra length
    return header;
}

function centralHeader({ nameBytes, method, time, date, crc, compSize, uncompSize, localOffset }: CentralHeaderFields): Buffer {
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0); // central directory signature
    header.writeUInt16LE(0x0314, 4); // made by: Unix, ZIP 2.0
    header.writeUInt16LE(20, 6); // version needed
    header.writeUInt16LE(0x0800, 8); // UTF-8 names
    header.writeUInt16LE(method, 10);
    header.writeUInt16LE(time, 12);
    header.writeUInt16LE(date, 14);
    header.writeUInt32LE(crc >>> 0, 16);
    header.writeUInt32LE(compSize >>> 0, 20);
    header.writeUInt32LE(uncompSize >>> 0, 24);
    header.writeUInt16LE(nameBytes.length, 28);
    header.writeUInt16LE(0, 30); // extra length
    header.writeUInt16LE(0, 32); // comment length
    header.writeUInt16LE(0, 34); // disk start
    header.writeUInt16LE(0, 36); // internal attrs
    header.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external attrs: regular file 0644
    header.writeUInt32LE(localOffset >>> 0, 42);
    return header;
}

function endOfCentralDirectory({ entries, cdSize, cdOffset }: { entries: number; cdSize: number; cdOffset: number }): Buffer {
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4); // disk number
    eocd.writeUInt16LE(0, 6); // cd start disk
    eocd.writeUInt16LE(entries, 8);
    eocd.writeUInt16LE(entries, 10);
    eocd.writeUInt32LE(cdSize >>> 0, 12);
    eocd.writeUInt32LE(cdOffset >>> 0, 16);
    eocd.writeUInt16LE(0, 20); // comment length
    return eocd;
}

function listFiles(dir: string, base: string = dir, result: ZipFileEntry[] = []): ZipFileEntry[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) listFiles(full, base, result);
        else if (entry.isFile()) result.push({ full, rel: path.relative(base, full).split(path.sep).join("/") });
    }
    return result;
}

export class PortableZipBuilder {
    #root: string;
    #version: string;
    #logger: LoggerLike;

    constructor(options: { root?: string; version?: string; logger?: LoggerLike } = {}) {
        this.#root = path.resolve(options.root || DEFAULT_ROOT);
        const pkg = JSON.parse(fs.readFileSync(path.join(this.#root, "package.json"), "utf8")) as { version: string };
        this.#version = options.version || pkg.version;
        this.#logger = { log: (options.logger && options.logger.log) || console.log };
    }

    get root(): string {
        return this.#root;
    }

    get version(): string {
        return this.#version;
    }

    getTargets(): ZipTarget[] {
        return [
            {
                key: "modern",
                src: path.join(this.#root, "dist", "win-modern", "win-unpacked"),
                out: path.join(this.#root, "dist", "win-modern", `2-Password-${this.#version}-win-x64.zip`)
            }
        ];
    }

    parseOnly(argv: string[]): string | null {
        const index = argv.indexOf("--only");
        if (index === -1) return null;
        const value = argv[index + 1];
        if (!this.getTargets().some((target) => target.key === value)) {
            throw new Error(`Unknown --only value: ${value}`);
        }
        return value;
    }

    /**
     * Adds one Deflate-compressed file to the archive and returns its central-directory data.
     */
    async #addFile(fd: number, entry: ZipFileEntry, startOffset: number, mtimeMs: number): Promise<AddedFile> {
        const nameBytes = Buffer.from(entry.rel, "utf8");
        const { time, date } = dosDateTime(mtimeMs);
        const headerOffset = startOffset;
        // Temporary zeroed header; rewritten once the CRC and sizes are known.
        writeAll(fd, localHeader({ nameBytes, method: 8, time, date, crc: 0, compSize: 0, uncompSize: 0 }), headerOffset);
        writeAll(fd, nameBytes, headerOffset + 30);

        const dataStart = headerOffset + 30 + nameBytes.length;
        let position = dataStart;
        let crc = 0;
        let uncompSize = 0;

        const meter = new Transform({
            transform(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null, data?: Buffer) => void) {
                crc = crc32Update(chunk, crc);
                uncompSize += chunk.length;
                callback(null, chunk);
            }
        });
        const sink = new Writable({
            write(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null) => void) {
                try {
                    writeAll(fd, chunk, position);
                    position += chunk.length;
                    callback();
                } catch (error) {
                    callback(error as Error);
                }
            }
        });

        await pipeline(fs.createReadStream(entry.full, { highWaterMark: 1 << 20 }), meter, zlib.createDeflateRaw({ level: 6 }), sink);

        const compSize = position - dataStart;
        if (uncompSize > 0xffffffff || compSize > 0xffffffff) {
            throw new Error(`File too large for a non-ZIP64 archive: ${entry.rel}`);
        }
        if (headerOffset > 0xffffffff) throw new Error("Archive exceeds 4 GB (ZIP64 not supported)");

        // Rewrite the local header with the final values.
        writeAll(fd, localHeader({ nameBytes, method: 8, time, date, crc, compSize, uncompSize }), headerOffset);

        return { entry, nameBytes, method: 8, time, date, crc, compSize, uncompSize, localOffset: headerOffset, endOffset: position };
    }

    /**
     * Builds one ZIP target. Returns null when the source directory is absent.
     */
    async buildZip(target: ZipTarget): Promise<string | null> {
        if (!fs.existsSync(target.src)) {
            this.#logger.log(`skip ${target.key}: not found ${path.relative(this.#root, target.src)}`);
            return null;
        }
        const files = listFiles(target.src).sort((a, b) => a.rel.localeCompare(b.rel, "en"));
        const exe = files.find((file) => file.rel.toLowerCase() === "2 password.exe");
        if (!exe) throw new Error(`2 Password.exe not found inside ${target.src}`);

        fs.mkdirSync(path.dirname(target.out), { recursive: true });
        fs.rmSync(target.out, { force: true });
        const fd = fs.openSync(target.out, "w+");
        const started = Date.now();
        const central: AddedFile[] = [];
        let offset = 0;
        try {
            for (const entry of files) {
                const stat = fs.statSync(entry.full);
                const added = await this.#addFile(fd, entry, offset, stat.mtimeMs);
                central.push(added);
                offset = added.endOffset;
            }
            const cdOffset = offset;
            for (const item of central) {
                const header = centralHeader({ ...item });
                writeAll(fd, header, offset);
                offset += header.length;
                writeAll(fd, item.nameBytes, offset);
                offset += item.nameBytes.length;
            }
            const cdSize = offset - cdOffset;
            if (central.length > 0xffff) throw new Error("Too many files for a non-ZIP64 archive");
            const eocd = endOfCentralDirectory({ entries: central.length, cdSize, cdOffset });
            writeAll(fd, eocd, offset);
            offset += eocd.length;
        } finally {
            fs.closeSync(fd);
        }

        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        this.#logger.log(
            `${path.relative(this.#root, target.out)}  (${central.length} files, ${(offset / (1024 * 1024)).toFixed(1)} MB, ${seconds}s)`
        );
        return target.out;
    }

    /**
     * Builds every target (or the one selected by --only).
     */
    async buildAll(only: string | null = null): Promise<{ built: number; outputs: string[] }> {
        let built = 0;
        const outputs: string[] = [];
        for (const target of this.getTargets()) {
            if (only && target.key !== only) continue;
            const output = await this.buildZip(target);
            if (output) {
                built++;
                outputs.push(output);
            }
        }
        return { built, outputs };
    }
}
