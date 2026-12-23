import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assetsDir = path.join(root, "assets");
const builderConfig = fs.readFileSync(path.join(root, "electron-builder.yml"), "utf8");
const legacyConfig = fs.readFileSync(path.join(root, "electron-builder.legacy.yml"), "utf8");
const brandScript = fs.readFileSync(path.join(root, "scripts", "make-installer-brand.ps1"), "utf8");

function readBmp(filePath) {
    const buffer = fs.readFileSync(filePath);
    assert.equal(buffer.subarray(0, 2).toString("ascii"), "BM", `${filePath} is not a BMP`);
    const dibSize = buffer.readUInt32LE(14);
    assert.equal(dibSize, 40, `${filePath} must use a BITMAPINFOHEADER`);
    return {
        buffer,
        width: buffer.readInt32LE(18),
        height: Math.abs(buffer.readInt32LE(22)),
        planes: buffer.readUInt16LE(26),
        bitsPerPixel: buffer.readUInt16LE(28),
        compression: buffer.readUInt32LE(30),
    };
}

function readIcoSizes(filePath) {
    const buffer = fs.readFileSync(filePath);
    assert.equal(buffer.readUInt16LE(0), 0, `${filePath} reserved field`);
    assert.equal(buffer.readUInt16LE(2), 1, `${filePath} is not an ICO`);
    const count = buffer.readUInt16LE(4);
    const sizes = [];
    for (let i = 0; i < count; i++) {
        const offset = 6 + i * 16;
        sizes.push((buffer[offset] || 256) + "x" + (buffer[offset + 1] || 256));
    }
    return sizes;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readIcoFrames(filePath) {
    const buffer = fs.readFileSync(filePath);
    const count = buffer.readUInt16LE(4);
    const frames = [];
    for (let i = 0; i < count; i++) {
        const entry = 6 + i * 16;
        const length = buffer.readUInt32LE(entry + 8);
        const offset = buffer.readUInt32LE(entry + 12);
        const data = buffer.subarray(offset, offset + length);
        frames.push({
            width: buffer[entry] || 256,
            height: buffer[entry + 1] || 256,
            bpp: buffer.readUInt16LE(entry + 6),
            length,
            isPng: data.subarray(0, 8).equals(PNG_SIGNATURE),
            dibHeaderSize: data.readUInt32LE(0),
            dibWidth: data.readInt32LE(4),
            dibHeight: data.readInt32LE(8),
            dibBitCount: data.readUInt16LE(14),
            dibCompression: data.readUInt32LE(16),
        });
    }
    return frames;
}

test("electron-builder references dedicated installer branding resources", () => {
    const expected = {
        installerIcon: "assets/installerIcon.ico",
        uninstallerIcon: "assets/uninstallerIcon.ico",
        installerHeaderIcon: "assets/installerHeaderIcon.ico",
        installerSidebar: "assets/installerSidebar.bmp",
        uninstallerSidebar: "assets/uninstallerSidebar.bmp",
        installerHeader: "assets/installerHeader.bmp",
    };
    for (const [key, value] of Object.entries(expected)) {
        assert.match(
            builderConfig,
            new RegExp(`^\\s{2}${key}:\\s*${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m"),
            `nsis.${key} must point to ${value}`
        );
        assert.ok(fs.existsSync(path.join(root, value)), `missing installer branding asset: ${value}`);
    }

    // The Legacy build inherits the nsis section from the main config, so it uses the same branding automatically.
    assert.match(legacyConfig, /^extends:\s*\.\/electron-builder\.yml\s*$/m);

    for (const name of ["installerIcon.ico", "uninstallerIcon.ico", "installerHeaderIcon.ico", "installerSidebar.bmp", "uninstallerSidebar.bmp", "installerHeader.bmp"]) {
        assert.ok(brandScript.includes(name), `scripts/make-installer-brand.ps1 must generate ${name}`);
    }
});

test("installer icons are the exact application logo (multi-size ICO)", () => {
    const appIcon = fs.readFileSync(path.join(assetsDir, "icon.ico"));
    for (const name of ["installerIcon.ico", "uninstallerIcon.ico", "installerHeaderIcon.ico"]) {
        const icon = fs.readFileSync(path.join(assetsDir, name));
        assert.ok(icon.equals(appIcon), `${name} must match assets/icon.ico byte-for-byte`);
    }
    assert.deepEqual(readIcoSizes(path.join(assetsDir, "installerIcon.ico")), [
        "16x16", "24x24", "32x32", "48x48", "64x64", "128x128", "256x256",
    ]);
});

test("icon frames use uncompressed DIB below 256px so Chromium download UI shows the padlock", () => {
    const frames = readIcoFrames(path.join(assetsDir, "icon.ico"));
    assert.deepEqual(frames.map((frame) => frame.width + "x" + frame.height), [
        "16x16", "24x24", "32x32", "48x48", "64x64", "128x128", "256x256",
    ]);
    for (const frame of frames) {
        assert.equal(frame.bpp, 32, `${frame.width}px frame must be 32bpp`);
        if (frame.width === 256) {
            // 256x256 remains PNG per the ICO convention.
            assert.ok(frame.isPng, "256px frame must be PNG-compressed");
            continue;
        }
        // Chromium browsers (download history and bubble) ignore PNG frames when
        // extracting an exe icon; therefore smaller frames must be uncompressed DIB.
        assert.equal(frame.isPng, false, `${frame.width}px frame must not be PNG`);
        assert.equal(frame.dibHeaderSize, 40, `${frame.width}px frame must use BITMAPINFOHEADER`);
        assert.equal(frame.dibWidth, frame.width);
        assert.equal(frame.dibHeight, frame.width * 2, "DIB height covers XOR + AND masks");
        assert.equal(frame.dibBitCount, 32);
        assert.equal(frame.dibCompression, 0, "DIB must be uncompressed BI_RGB");
        const maskStride = Math.ceil(frame.width / 32) * 4;
        assert.equal(frame.length, 40 + frame.width * frame.width * 4 + maskStride * frame.width);
    }

    const generator = fs.readFileSync(path.join(root, "scripts", "make-icon.ps1"), "utf8");
    assert.match(generator, /function ConvertTo-IconDibBytes/, "make-icon.ps1 must generate DIB frames");
});

test("installer wizard and header bitmaps have NSIS MUI dimensions and 24-bit color", () => {
    const sidebars = ["installerSidebar.bmp", "uninstallerSidebar.bmp"];
    for (const name of sidebars) {
        const bmp = readBmp(path.join(assetsDir, name));
        assert.equal(bmp.width, 164, `${name} width must be 164px`);
        assert.equal(bmp.height, 314, `${name} height must be 314px`);
        assert.equal(bmp.planes, 1);
        assert.equal(bmp.bitsPerPixel, 24, `${name} must be 24-bit BMP`);
        assert.equal(bmp.compression, 0, `${name} must be uncompressed`);
    }
    assert.ok(
        fs.readFileSync(path.join(assetsDir, sidebars[0])).equals(fs.readFileSync(path.join(assetsDir, sidebars[1]))),
        "uninstaller sidebar should reuse the branded installer artwork"
    );

    const header = readBmp(path.join(assetsDir, "installerHeader.bmp"));
    assert.equal(header.width, 150, "installerHeader.bmp width must be 150px");
    assert.equal(header.height, 57, "installerHeader.bmp height must be 57px");
    assert.equal(header.planes, 1);
    assert.equal(header.bitsPerPixel, 24, "installerHeader.bmp must be 24-bit BMP");
    assert.equal(header.compression, 0, "installerHeader.bmp must be uncompressed");
});

test("branded sidebar artwork is distinct from a blank canvas (contains logo blue and white text pixels)", () => {
    const bmp = readBmp(path.join(assetsDir, "installerSidebar.bmp"));
    const pixelOffset = bmp.buffer.readUInt32LE(10);
    const rowSize = Math.ceil((bmp.width * 3) / 4) * 4;
    let bluePixels = 0;
    let whitePixels = 0;
    let darkPixels = 0;
    for (let y = 0; y < bmp.height; y++) {
        for (let x = 0; x < bmp.width; x++) {
            const offset = pixelOffset + y * rowSize + x * 3;
            const b = bmp.buffer[offset];
            const g = bmp.buffer[offset + 1];
            const r = bmp.buffer[offset + 2];
            if (r > 190 && g > 190 && b > 190) whitePixels++;
            else if (b > 150 && b > r + 40) bluePixels++;
            else if (r < 40 && g < 50 && b < 90) darkPixels++;
        }
    }
    assert.ok(bluePixels > 1500, `expected brand-blue logo pixels, got ${bluePixels}`);
    assert.ok(whitePixels > 400, `expected white logo/text pixels, got ${whitePixels}`);
    assert.ok(darkPixels > 10000, `expected dark navy background pixels, got ${darkPixels}`);
});
