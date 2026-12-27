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

/**
 * @typedef {{ key: string, src: string, out: string }} ZipTarget
 * @typedef {{ full: string, rel: string }} ZipFileEntry
 * @typedef {{
 *     nameBytes: Buffer,
 *     method: number,
 *     time: number,
 *     date: number,
 *     crc: number,
 *     compSize: number,
 *     uncompSize: number
 * }} HeaderFields
 * @typedef {HeaderFields & { localOffset: number }} CentralHeaderFields
 * @typedef {HeaderFields & { entry: ZipFileEntry, localOffset: number, endOffset: number }} AddedFile
 * @typedef {{ log: (...args: unknown[]) => void }} LoggerLike
 */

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

/**
 * @param {Buffer} buffer
 * @param {number} [previous]
 * @returns {number}
 */
export function crc32Update(buffer, previous = 0) {
    let c = (previous ^ 0xffffffff) >>> 0;
    for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

/**
 * @param {number} ms
 * @returns {{ time: number, date: number }}
 */
function dosDateTime(ms) {
    const d = new Date(ms);
    const year = Math.max(1980, d.getFullYear());
    return {
        time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31),
        date: (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31)
    };
}

/**
 * @param {number} fd
 * @param {Buffer} buffer
 * @param {number} position
 * @returns {void}
 */
function writeAll(fd, buffer, position) {
    let written = 0;
    while (written < buffer.length) {
        written += fs.writeSync(fd, buffer, written, buffer.length - written, position + written);
    }
}

/**
 * @param {HeaderFields} fields
 * @returns {Buffer}
 */
function localHeader({ nameBytes, method, time, date, crc, compSize, uncompSize }) {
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

/**
 * @param {CentralHeaderFields} fields
 * @returns {Buffer}
 */
function centralHeader({ nameBytes, method, time, date, crc, compSize, uncompSize, localOffset }) {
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

/**
 * @param {{ entries: number, cdSize: number, cdOffset: number }} fields
 * @returns {Buffer}
 */
function endOfCentralDirectory({ entries, cdSize, cdOffset }) {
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

/**
 * @param {string} dir
 * @param {string} [base]
 * @param {ZipFileEntry[]} [result]
 * @returns {ZipFileEntry[]}
 */
function listFiles(dir, base = dir, result = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) listFiles(full, base, result);
        else if (entry.isFile()) result.push({ full, rel: path.relative(base, full).split(path.sep).join("/") });
    }
    return result;
}

export class PortableZipBuilder {
    /** @type {string} */
    #root;
    /** @type {string} */
    #version;
    /** @type {LoggerLike} */
    #logger;

    /**
     * @param {{ root?: string, version?: string, logger?: LoggerLike }} [options]
     */
    constructor(options = {}) {
        this.#root = path.resolve(options.root || DEFAULT_ROOT);
        const pkg = JSON.parse(fs.readFileSync(path.join(this.#root, "package.json"), "utf8"));
        this.#version = options.version || pkg.version;
        this.#logger = { log: (options.logger && options.logger.log) || console.log };
    }

    /** @returns {string} */
    get root() {
        return this.#root;
    }

    /** @returns {string} */
    get version() {
        return this.#version;
    }

    /** @returns {ZipTarget[]} */
    getTargets() {
        return [
            {
                key: "modern",
                src: path.join(this.#root, "dist", "win-modern", "win-unpacked"),
                out: path.join(this.#root, "dist", "win-modern", `2-Password-${this.#version}-win-x64.zip`)
            }
        ];
    }

    /**
     * @param {string[]} argv Arguments after the script name.
     * @returns {string | null}
     */
    parseOnly(argv) {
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
     *
     * @param {number} fd
     * @param {ZipFileEntry} entry
     * @param {number} startOffset
     * @param {number} mtimeMs
     * @returns {Promise<AddedFile>}
     */
    async #addFile(fd, entry, startOffset, mtimeMs) {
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
            /** @param {Buffer} chunk @param {BufferEncoding} _encoding @param {(error?: Error | null, data?: Buffer) => void} callback */
            transform(chunk, _encoding, callback) {
                crc = crc32Update(chunk, crc);
                uncompSize += chunk.length;
                callback(null, chunk);
            }
        });
        const sink = new Writable({
            /** @param {Buffer} chunk @param {BufferEncoding} _encoding @param {(error?: Error | null) => void} callback */
            write(chunk, _encoding, callback) {
                try {
                    writeAll(fd, chunk, position);
                    position += chunk.length;
                    callback();
                } catch (error) {
                    callback(/** @type {Error} */ (error));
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
     *
     * @param {ZipTarget} target
     * @returns {Promise<string | null>}
     */
    async buildZip(target) {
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
        /** @type {AddedFile[]} */
        const central = [];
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
     *
     * @param {string | null} [only]
     * @returns {Promise<{ built: number, outputs: string[] }>}
     */
    async buildAll(only = null) {
        let built = 0;
        /** @type {string[]} */
        const outputs = [];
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
