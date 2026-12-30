import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const Policy = require("../src/clipboard-policy.js");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

interface AsyncClipboardOptions {
    readError?: Error;
    clearError?: Error;
    writeError?: Error;
    clear?: boolean;
    writeText?: boolean;
}

interface TestClipboard {
    calls: string[];
    value: () => string;
    readText: () => Promise<string>;
    clear?: () => void;
    writeText?: (text: string) => Promise<void>;
}

function asyncClipboard(initialText: string, options: AsyncClipboardOptions = {}): TestClipboard {
    let current = initialText;
    const calls: string[] = [];
    const clipboard: TestClipboard = {
        calls,
        value: () => current,
        async readText() {
            calls.push("read");
            if (options.readError) throw options.readError;
            return current;
        }
    };
    if (options.clear !== false) {
        clipboard.clear = () => {
            calls.push("clear");
            if (options.clearError) throw options.clearError;
            current = "";
        };
    }
    if (options.writeText !== false) {
        clipboard.writeText = async (text: string) => {
            calls.push(`write:${text}`);
            if (options.writeError) throw options.writeError;
            current = text;
        };
    }
    return clipboard;
}

function syncClipboard(initialText: string) {
    let current = initialText;
    const calls: string[] = [];
    return {
        calls,
        readText() {
            calls.push("read");
            return current;
        },
        clear() {
            calls.push("clear");
            current = "";
        },
        value: () => current
    };
}

test("shouldClearClipboard only accepts an exact non-empty match", () => {
    assert.equal(Policy.shouldClearClipboard("secret", "secret"), true);
    assert.equal(Policy.shouldClearClipboard("secret", "secret "), false);
    assert.equal(Policy.shouldClearClipboard("secret", "Secret"), false);
    assert.equal(Policy.shouldClearClipboard("secret", "other"), false);
    assert.equal(Policy.shouldClearClipboard("secret", ""), false);
    assert.equal(Policy.shouldClearClipboard("", ""), false);
    assert.equal(Policy.shouldClearClipboard(null, null), false);
    assert.equal(Policy.shouldClearClipboard(undefined, undefined), false);
    assert.equal(Policy.shouldClearClipboard(123, 123), false);
    // Unicode / Arabic / emoji must compare exactly, without trimming or normalization.
    assert.equal(Policy.shouldClearClipboard("كلمة السر 🔐", "كلمة السر 🔐"), true);
    assert.equal(Policy.shouldClearClipboard("أحمد", "احمد"), false);
    assert.equal(Policy.shouldClearClipboard("🔐", "🔐 "), false);
});

test("desktop async adapter clears only a matching clipboard and never writes", async () => {
    const clipboard = asyncClipboard("token-1");
    const result = await Policy.clearIfUnchanged(clipboard, "token-1");

    assert.equal(result.status, Policy.STATUS.CLEARED);
    assert.deepEqual(clipboard.calls, ["read", "clear"]);
    assert.equal(clipboard.value(), "");
});

test("synchronous clipboard adapter supports a matching readText", async () => {
    const clipboard = syncClipboard("sync-token");
    const result = await Policy.clearIfUnchanged(clipboard, "sync-token");

    assert.equal(result.status, Policy.STATUS.CLEARED);
    assert.deepEqual(clipboard.calls, ["read", "clear"]);
    assert.equal(clipboard.value(), "");
});

test("replaced clipboard content is left untouched", async () => {
    const external = asyncClipboard("copied-by-user");
    const result = await Policy.clearIfUnchanged(external, "app-password");

    assert.equal(result.status, Policy.STATUS.CHANGED);
    assert.deepEqual(external.calls, ["read"]);
    assert.equal(external.value(), "copied-by-user");
});

test("a failed or rejected clipboard read leaves the clipboard untouched", async () => {
    const throwing = asyncClipboard("app-password", { readError: new Error("denied") });
    const rejected = await Policy.clearIfUnchanged(throwing, "app-password");
    assert.equal(rejected.status, Policy.STATUS.UNVERIFIED);
    assert.deepEqual(throwing.calls, ["read"]);
    assert.equal(throwing.value(), "app-password");

    const pwa = asyncClipboard("app-password", { clear: false, readError: new Error("NotAllowedError") });
    const pwaResult = await Policy.clearIfUnchanged(pwa, "app-password");
    assert.equal(pwaResult.status, Policy.STATUS.UNVERIFIED);
    assert.deepEqual(pwa.calls, ["read"]);
    assert.equal(pwa.value(), "app-password");
});

test("missing readText or missing clear/writeText reports unsupported without writing", async () => {
    const noRead = {
        clear() {
            throw new Error("must not be called");
        }
    };
    assert.equal((await Policy.clearIfUnchanged(noRead, "secret")).status, Policy.STATUS.UNSUPPORTED);
    assert.equal((await Policy.clearIfUnchanged(null, "secret")).status, Policy.STATUS.UNSUPPORTED);
    assert.equal((await Policy.clearIfUnchanged(undefined, "secret")).status, Policy.STATUS.UNSUPPORTED);

    const readOnly = asyncClipboard("secret", { clear: false, writeText: false });
    const result = await Policy.clearIfUnchanged(readOnly, "secret");
    assert.equal(result.status, Policy.STATUS.UNSUPPORTED);
    assert.deepEqual(readOnly.calls, ["read"]);
});

test("invalid expected text never reads, clears, or writes", async () => {
    for (const expected of ["", null, undefined, 0, false, {}, "x".repeat(0)]) {
        const clipboard = asyncClipboard("anything");
        const result = await Policy.clearIfUnchanged(clipboard, expected);
        assert.equal(result.status, Policy.STATUS.INVALID);
        assert.deepEqual(clipboard.calls, []);
        assert.equal(clipboard.value(), "anything");
    }
});

test("non-string clipboard values are treated as a mismatch", async () => {
    for (const value of [null, undefined, 12, false, {}, ["secret"]]) {
        const clipboard = {
            calls: [] as string[],
            readText() {
                this.calls.push("read");
                return value;
            },
            clear() {
                this.calls.push("clear");
            }
        };
        const result = await Policy.clearIfUnchanged(clipboard, "secret");
        assert.equal(result.status, Policy.STATUS.CHANGED);
        assert.deepEqual(clipboard.calls, ["read"]);
    }
});

test("PWA adapter clears with writeText after a matching readText, in order", async () => {
    const clipboard = asyncClipboard("browser-token", { clear: false });
    const result = await Policy.clearIfUnchanged(clipboard, "browser-token");

    assert.equal(result.status, Policy.STATUS.CLEARED);
    assert.deepEqual(clipboard.calls, ["read", "write:"]);
    assert.equal(clipboard.value(), "");
});

test("PWA adapter never blind-writes an empty string when verification fails", async () => {
    const changed = asyncClipboard("something-else", { clear: false });
    assert.equal((await Policy.clearIfUnchanged(changed, "browser-token")).status, Policy.STATUS.CHANGED);
    assert.deepEqual(changed.calls, ["read"]);
    assert.equal(changed.value(), "something-else");

    const denied = asyncClipboard("browser-token", { clear: false, readError: new Error("NotAllowedError") });
    assert.equal((await Policy.clearIfUnchanged(denied, "browser-token")).status, Policy.STATUS.UNVERIFIED);
    assert.deepEqual(denied.calls, ["read"]);
    assert.equal(denied.value(), "browser-token");

    const writeOnly = {
        writeText() {
            throw new Error("must not be called without readText");
        }
    };
    assert.equal((await Policy.clearIfUnchanged(writeOnly, "browser-token")).status, Policy.STATUS.UNSUPPORTED);
});

test("a failed clear or writeText reports clear-failed without throwing", async () => {
    const desktop = asyncClipboard("token", { clearError: new Error("clear failed") });
    assert.equal((await Policy.clearIfUnchanged(desktop, "token")).status, Policy.STATUS.CLEAR_FAILED);
    assert.equal(desktop.value(), "token");

    const pwa = asyncClipboard("token", { clear: false, writeError: new Error("write failed") });
    assert.equal((await Policy.clearIfUnchanged(pwa, "token")).status, Policy.STATUS.CLEAR_FAILED);
    assert.deepEqual(pwa.calls, ["read", "write:"]);
    assert.equal(pwa.value(), "token");
});

test("Unicode clipboard values are cleared only on an exact match", async () => {
    const clipboard = asyncClipboard("كلمة السر 🔐");
    const result = await Policy.clearIfUnchanged(clipboard, "كلمة السر 🔐");
    assert.equal(result.status, Policy.STATUS.CLEARED);
    assert.equal(clipboard.value(), "");
});

test("production code routes every clipboard clear through the shared policy", () => {
    const main = fs.readFileSync(path.join(root, "main.ts"), "utf8");
    const clipboardService = fs.readFileSync(path.join(root, "application", "clipboard-service.ts"), "utf8");
    const renderer = fs.readFileSync(path.join(root, "src", "renderer.ts"), "utf8");
    const shell = fs.readFileSync(path.join(root, "src", "index.html"), "utf8");

    // The verified clear lives in application/clipboard-service.ts (PR-M4 module extraction).
    assert.match(clipboardService, /ClipboardPolicy\.clearIfUnchanged\(clipboard, expectedText\)/);
    assert.doesNotMatch(clipboardService, /clipboard\.clear\(/, "clipboard service must not clear the clipboard without verification");
    assert.doesNotMatch(main, /clipboard\.clear\(/, "main.ts must not clear the clipboard without verification");
    assert.doesNotMatch(main, /clipboard\.writeText\(/, "main.ts must delegate clipboard writes to ClipboardService");
    assert.match(main, /new ClipboardService\(\{/);
    assert.match(renderer, /window\.ClipboardPolicy\.clearIfUnchanged\(navigator\.clipboard, expected\)/);
    assert.doesNotMatch(
        renderer,
        /navigator\.clipboard\.writeText\(\s*["'`]["'`]\s*\)/,
        "renderer must not blind-write an empty clipboard"
    );
    assert.ok(shell.indexOf('src="clipboard-policy.js"') > shell.indexOf('src="core.js"'));
    assert.ok(shell.indexOf('src="clipboard-policy.js"') < shell.indexOf('src="renderer.js"'));
});
