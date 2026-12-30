import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as yaml from "js-yaml";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflowDir = path.join(root, ".github", "workflows");
const workflowFiles = fs.readdirSync(workflowDir).filter((name) => /\.ya?ml$/.test(name));
const workflows = Object.fromEntries(workflowFiles.map((name) => [name, fs.readFileSync(path.join(workflowDir, name), "utf8")]));
const dependabot = fs.readFileSync(path.join(root, ".github", "dependabot.yml"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

const EXTERNAL_ACTION = /^\s*(?:-\s+)?uses:\s+([A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+)@([^\s#]+)(?:\s+#\s*(\S+))?/;

interface WorkflowJob {
    uses?: unknown;
    steps?: unknown;
}

interface WorkflowDocument {
    jobs?: Record<string, WorkflowJob>;
}

interface DependabotDocument {
    version?: unknown;
    updates?: unknown;
}

interface BuilderDocument {
    electronFuses?: unknown;
    asar?: unknown;
    files: string[];
}

interface PrettierConfig {
    endOfLine?: unknown;
    trailingComma?: unknown;
    printWidth?: unknown;
    overrides: Array<{ files: string | string[]; options: { printWidth?: number } }>;
}

interface TsConfigDocument {
    extends?: string;
    include: string[];
    references: Array<{ path: string }>;
    compilerOptions: Record<string, unknown> & { lib?: string[]; types?: string[] };
}

function readJson<T>(name: string): T {
    return JSON.parse(fs.readFileSync(path.join(root, name), "utf8")) as T;
}

test("all workflow, Dependabot, and builder YAML files parse with the expected structure", () => {
    for (const [name, text] of Object.entries(workflows)) {
        const doc = yaml.load(text) as WorkflowDocument | null | undefined;
        assert.ok(doc && typeof doc === "object" && !Array.isArray(doc), `${name}: must be a YAML mapping`);
        assert.ok(doc.jobs && typeof doc.jobs === "object", `${name}: must declare jobs`);
        for (const [jobId, jobEntry] of Object.entries(doc.jobs)) {
            const job = jobEntry;
            if (typeof job.uses === "string") {
                // Reusable-workflow caller job: it delegates its steps to the called workflow.
                assert.match(
                    job.uses,
                    /^\.\/\.github\/workflows\/[a-z0-9-]+\.ya?ml$/,
                    `${name}: job ${jobId} uses a local reusable workflow`
                );
                continue;
            }
            assert.ok(Array.isArray(job.steps) && job.steps.length > 0, `${name}: job ${jobId} must declare steps`);
            for (const step of job.steps) {
                assert.ok(step && typeof step === "object", `${name}: job ${jobId} has an invalid step`);
            }
        }
    }

    const dependabotDoc = yaml.load(dependabot) as DependabotDocument;
    assert.equal(dependabotDoc.version, 2);
    assert.ok(Array.isArray(dependabotDoc.updates) && dependabotDoc.updates.length === 2);

    const builderDoc = yaml.load(fs.readFileSync(path.join(root, "electron-builder.yml"), "utf8")) as BuilderDocument;
    assert.ok(builderDoc.electronFuses && typeof builderDoc.electronFuses === "object");
    assert.equal(builderDoc.asar, true);
    for (const required of [
        "main.js",
        "preload.js",
        "settings-store.js",
        "application/**/*.js",
        "electron/**/*.js",
        "src/**/*.js",
        "src/index.html",
        "src/styles.css",
        "src/flags/**/*"
    ]) {
        assert.ok(builderDoc.files.includes(required), `electron-builder.yml must package ${required}`);
    }
    assert.ok(!builderDoc.files.includes("src/**/*"), "electron-builder.yml must not package TypeScript sources with a broad src glob");
    for (const entry of builderDoc.files) {
        assert.doesNotMatch(entry, /\.(?:ts|mts|cts)$/, `electron-builder.yml must not package TypeScript source ${entry}`);
    }
});

test("every external GitHub Action is pinned to a full commit SHA with a version comment", () => {
    let count = 0;
    for (const [name, text] of Object.entries(workflows)) {
        for (const [index, line] of text.split("\n").entries()) {
            if (/^\s*#/.test(line)) continue; // commented-out examples are not executed
            const match = EXTERNAL_ACTION.exec(line);
            if (!match) continue;
            count++;
            const [, action, ref, comment] = match;
            assert.match(
                ref,
                /^[0-9a-f]{40}$/,
                `${name}:${index + 1}: ${action} must be pinned to a 40-character commit SHA, got "${ref}"`
            );
            assert.match(comment || "", /^v\d+(\.\d+){0,2}$/, `${name}:${index + 1}: ${action} must keep a # vX.Y.Z comment`);
        }
    }
    assert.ok(count >= 30, `expected to inspect all action references, found ${count}`);
});

test("workflows use read-only default permissions, concurrency, and safe triggers", () => {
    for (const [name, text] of Object.entries(workflows)) {
        const topLevelPermissions = /^permissions:\n((?:  [^\n]*\n)+)/m.exec(text);
        assert.ok(topLevelPermissions, `${name}: must declare top-level permissions`);
        const entries = topLevelPermissions[1]
            .trimEnd()
            .split("\n")
            .map((line) => line.trim());
        assert.deepEqual(entries, ["contents: read"], `${name}: top-level permissions must be contents: read only`);

        // Reusable workflows (workflow_call) inherit the caller's concurrency group;
        // every standalone workflow must declare its own.
        if (/^on:\n  workflow_call:/m.test(text)) {
            assert.match(text, /^env:\n  NODE_VERSION: "26"$/m, `${name}: reusable workflow must set the shared Node version`);
        } else {
            assert.match(text, /^concurrency:\n/m, `${name}: must declare concurrency (or be a reusable workflow called by one that does)`);
        }
        assert.doesNotMatch(text, /^\s*pull_request_target:/m, `${name}: pull_request_target is forbidden`);
        assert.doesNotMatch(text, /^\s*workflow_run:/m, `${name}: workflow_run is forbidden`);
        assert.doesNotMatch(text, /permissions:\s*write-all/, `${name}: write-all permissions are forbidden`);
    }
});

test("every checkout step disables persisted Git credentials", () => {
    for (const [name, text] of Object.entries(workflows)) {
        const lines = text.split("\n");
        for (let i = 0; i < lines.length; i++) {
            if (!lines[i].includes("uses: actions/checkout@")) continue;
            const lookahead = lines.slice(i + 1, i + 8);
            const nextStep = lookahead.findIndex((line) => /^\s*-\s+(name|uses):/.test(line));
            const stepLines = nextStep === -1 ? lookahead : lookahead.slice(0, nextStep);
            assert.ok(
                stepLines.some((line) => /^\s+persist-credentials: false\s*$/.test(line)),
                `${name}:${i + 1}: checkout step must set persist-credentials: false`
            );
        }
    }
});

test("Dependabot monitors npm and GitHub Actions weekly", () => {
    assert.match(dependabot, /^version: 2$/m);
    const ecosystems = [...dependabot.matchAll(/^\s+(?:-\s+)?package-ecosystem:\s*(\S+)\s*$/gm)].map((match) => match[1]);
    assert.deepEqual(ecosystems.sort(), ["github-actions", "npm"]);
    const intervals = [...dependabot.matchAll(/^\s+interval:\s*(\S+)\s*$/gm)].map((match) => match[1]);
    assert.equal(intervals.length, 2);
    assert.ok(intervals.every((interval) => interval === "weekly"));
});

test("dependency review workflow runs on pull requests only", () => {
    const review = workflows["dependency-review.yml"];
    assert.ok(review, "dependency-review.yml must exist");
    assert.match(review, /^on:\n  pull_request:\n    branches: \[main\]\n/m);
    assert.doesNotMatch(review, /^\s+(push|workflow_dispatch|tags|schedule):/m);
    assert.match(review, /uses: actions\/dependency-review-action@[0-9a-f]{40}/);
    assert.match(review, /fail-on-severity: high/);
    assert.match(review, /comment-summary-in-pr: never/);
    assert.doesNotMatch(review, /pull-requests:\s*write/, "fork PRs get a read-only token; the workflow must not require write access");
});

test("toolchain metadata and scripts are declared for reproducible local and CI runs", () => {
    assert.match(pkg.engines.node, /^>=24/);
    assert.match(pkg.engines.npm, /^>=11/);
    assert.match(pkg.packageManager, /^npm@\d+\.\d+\.\d+$/);
    assert.equal(typeof pkg.scripts.lint, "string");
    assert.equal(typeof pkg.scripts.sbom, "string");
    assert.match(pkg.scripts.test, /tests\/workflow-security\.test\.mjs/);
    assert.match(pkg.scripts.test, /tests\/hardening\.test\.mjs/);
    assert.match(pkg.scripts.test, /tests\/core-fuzz\.test\.mjs/);
    for (const testFile of [
        "tests/core-modules.test.mjs",
        "tests/application-services.test.mjs",
        "tests/electron-modules.test.mjs",
        "tests/build-modules.test.mjs"
    ]) {
        assert.ok(pkg.scripts.test.includes(testFile), `npm test must run ${testFile}`);
    }
    assert.equal(fs.readFileSync(path.join(root, ".nvmrc"), "utf8").trim(), "26");

    const core = workflows["core.yml"];
    assert.match(core, /NODE_VERSION: "26"/);
    assert.match(core, /run: npm run build/);
    assert.match(core, /run: npm run lint/);
    assert.match(core, /run: npm audit --audit-level=high/);
    assert.match(core, /run: npm run sbom/);
});

test("formatting and workflow-lint tooling are pinned and enforced in CI", () => {
    assert.equal(typeof pkg.scripts.format, "string");
    assert.equal(typeof pkg.scripts["format:check"], "string");
    assert.match(pkg.scripts.format, /^prettier --write\b/);
    assert.match(pkg.scripts["format:check"], /^prettier --check\b/);
    assert.match(pkg.devDependencies.prettier, /^\d+\.\d+\.\d+$/);

    const prettierConfig = readJson<PrettierConfig>(".prettierrc.json");
    assert.equal(prettierConfig.endOfLine, "lf");
    assert.equal(prettierConfig.trailingComma, "none");
    assert.equal(prettierConfig.printWidth, 140);
    assert.ok(
        prettierConfig.overrides.some((entry) => entry.files.includes("src/i18n.ts") && entry.options.printWidth === 200),
        "src/i18n.ts must keep a wider print width so translations are not reflowed"
    );

    const ignore = fs.readFileSync(path.join(root, ".prettierignore"), "utf8");
    for (const pattern of [
        "package-lock.json",
        "src/wordlist.ts",
        "website/app/",
        "website/download.html",
        "winget-manifests/",
        "/main.js",
        "/tests/*.mjs"
    ]) {
        assert.ok(ignore.includes(pattern), `.prettierignore must exclude ${pattern}`);
    }

    const core = workflows["core.yml"];
    assert.match(core, /run: npm run format:check/);
    assert.match(core, /ACTIONLINT_VERSION: "1\.7\.12"/);
    assert.match(core, /ACTIONLINT_SHA256: "[0-9a-f]{64}"/);
    assert.match(core, /sha256sum --check/);
    assert.match(core, /actionlint" -oneline -shellcheck=/);

    const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
    const sourceMap = fs.readFileSync(path.join(root, "docs", "source-map.md"), "utf8");
    for (const doc of [readme, sourceMap]) {
        assert.match(doc, /ESLint 10/);
        assert.match(doc, /Prettier/);
        assert.match(doc, /actionlint/);
    }
});

test("GitHub language statistics exclude generated website/app output", () => {
    const gitattributes = fs.readFileSync(path.join(root, ".gitattributes"), "utf8");
    const rules = gitattributes.split(/\r?\n/).filter((line) => line.startsWith("website/app/"));
    assert.ok(
        rules.some((line) => /\slinguist-generated=true\b/.test(line) && /\slinguist-detectable=false\b/.test(line)),
        ".gitattributes must mark generated website/app files as linguist-generated and linguist-detectable=false"
    );
    const syncWeb = fs.readFileSync(path.join(root, "scripts", "sync-web.mts"), "utf8");
    assert.match(syncWeb, /path\.join\(root,\s*"website",\s*"app"\)/, "website/app must stay generated by scripts/sync-web.mts");
    assert.ok(fs.existsSync(path.join(root, "website", "app", "core.js")), "website/app must contain the generated PWA runtime");
});

test("TypeScript migration is strict, boundary-scoped, builds every source tree, and is enforced in CI", () => {
    for (const scope of ["main", "renderer", "build", "test"]) {
        assert.match(pkg.scripts.typecheck, new RegExp(`\\btsc -p tsconfig\\.${scope}\\.json\\b`));
        assert.match(pkg.scripts.build, new RegExp(`\\btsc -p tsconfig\\.${scope}\\.json\\b`));
    }
    assert.match(pkg.scripts.build, /tsc -p/);
    assert.match(pkg.scripts.pretest, /npm run build/);
    assert.match(pkg.devDependencies.typescript, /^\d+\.\d+\.\d+$/);
    assert.match(pkg.devDependencies["js-yaml"], /^\d+\.\d+\.\d+$/);
    assert.ok(
        !fs.existsSync(path.join(root, "types", "shared", "js-yaml.d.ts")),
        "js-yaml 5 ships its own types; an ambient declaration must not shadow them"
    );

    const base = readJson<TsConfigDocument>("tsconfig.base.json");
    const baseOptions = base.compilerOptions;
    for (const option of ["strict", "noImplicitAny", "strictNullChecks", "noUnusedLocals", "noEmitOnError"]) {
        assert.equal(baseOptions[option], true, `tsconfig.base.json: compilerOptions.${option} must be true`);
    }
    assert.notEqual(baseOptions.allowJs, true, "the migrated project must not depend on allowJs");
    assert.notEqual(baseOptions.checkJs, true, "the migrated project must not depend on checkJs");
    assert.notEqual(baseOptions.noEmit, true, "tsconfig.base.json must allow tsc to emit compiled JavaScript");

    const main = readJson<TsConfigDocument>("tsconfig.main.json");
    const mainOptions = main.compilerOptions;
    assert.equal(main.extends, "./tsconfig.base.json");
    assert.equal(mainOptions.module, "NodeNext");
    assert.equal(mainOptions.moduleResolution, "NodeNext");
    assert.deepEqual(mainOptions.lib, ["ES2024"]);
    assert.ok(mainOptions.types?.includes("node"), "Electron main scope must include Node.js types");
    for (const entry of [
        "main.ts",
        "preload.ts",
        "settings-store.ts",
        "application/**/*.ts",
        "electron/**/*.ts",
        "types/shared/**/*.d.ts",
        "types/main/**/*.d.ts"
    ]) {
        assert.ok(main.include.includes(entry), `tsconfig.main.json must include ${entry}`);
    }
    for (const entry of main.include) {
        assert.doesNotMatch(entry, /\.(?:js|mjs|cjs)$/, `tsconfig.main.json must compile TypeScript, not ${entry}`);
    }
    assert.ok(!main.include.some((entry) => entry.includes("renderer")), "Electron main config must not include renderer files");

    const renderer = readJson<TsConfigDocument>("tsconfig.renderer.json");
    const rendererOptions = renderer.compilerOptions;
    assert.equal(renderer.extends, "./tsconfig.base.json");
    assert.equal(rendererOptions.module, "preserve");
    assert.ok(rendererOptions.lib?.includes("DOM"), "renderer scope must include DOM types");
    assert.deepEqual(rendererOptions.types, [], "renderer scope must not include Node.js types");
    for (const entry of [
        "src/core.ts",
        "src/core/*.ts",
        "src/clipboard-policy.ts",
        "src/i18n.ts",
        "src/renderer.ts",
        "src/web.ts",
        "src/sw.ts",
        "src/wordlist.ts",
        "types/shared/**/*.d.ts",
        "types/renderer/**/*.d.ts"
    ]) {
        assert.ok(renderer.include.includes(entry), `tsconfig.renderer.json must include ${entry}`);
    }
    for (const entry of renderer.include) {
        assert.doesNotMatch(entry, /\.(?:js|mjs|cjs)$/, `tsconfig.renderer.json must compile TypeScript, not ${entry}`);
    }
    for (const forbidden of ["main.ts", "preload.ts", "settings-store.ts"]) {
        assert.ok(!renderer.include.includes(forbidden), `renderer config must not include ${forbidden}`);
    }

    const build = readJson<TsConfigDocument>("tsconfig.build.json");
    const buildOptions = build.compilerOptions;
    assert.equal(build.extends, "./tsconfig.base.json");
    assert.equal(buildOptions.module, "NodeNext");
    assert.equal(buildOptions.moduleResolution, "NodeNext");
    assert.deepEqual(buildOptions.lib, ["ES2024"]);
    assert.ok(buildOptions.types?.includes("node"), "build scope must include Node.js types");
    for (const entry of ["build/**/*.mts", "scripts/**/*.mts", "types/shared/**/*.d.ts"]) {
        assert.ok(build.include.includes(entry), `tsconfig.build.json must include ${entry}`);
    }
    for (const entry of build.include) {
        assert.doesNotMatch(entry, /\.(?:js|mjs|cjs)$/, `tsconfig.build.json must compile TypeScript, not ${entry}`);
    }
    for (const forbidden of ["main.ts", "preload.ts", "settings-store.ts", "src/renderer.ts"]) {
        assert.ok(!build.include.includes(forbidden), `build config must not include ${forbidden}`);
    }

    const testConfig = readJson<TsConfigDocument>("tsconfig.test.json");
    const testOptions = testConfig.compilerOptions;
    assert.equal(testConfig.extends, "./tsconfig.base.json");
    assert.equal(testOptions.module, "NodeNext");
    assert.equal(testOptions.moduleResolution, "NodeNext");
    assert.ok(testConfig.include.includes("tests/**/*.mts"), "tsconfig.test.json must compile tests/**/*.mts");
    assert.ok(testOptions.types?.includes("node"), "test scope must include Node.js types");

    const rootConfig = readJson<TsConfigDocument>("tsconfig.json");
    assert.deepEqual(rootConfig.references.map((reference) => reference.path).sort(), [
        "./tsconfig.build.json",
        "./tsconfig.main.json",
        "./tsconfig.renderer.json",
        "./tsconfig.test.json"
    ]);

    for (const declaration of [
        "types/shared/ipc.d.ts",
        "types/shared/settings.d.ts",
        "types/shared/core.d.ts",
        "types/shared/core-modules.d.ts",
        "types/shared/facades.d.ts",
        "types/main/globals.d.ts",
        "types/renderer/globals.d.ts"
    ]) {
        assert.ok(fs.existsSync(path.join(root, declaration)), `${declaration} must exist`);
    }

    for (const modulePath of [
        "src/core/constants.ts",
        "src/core/secure-random.ts",
        "src/core/charset-policy.ts",
        "src/core/entropy-calculator.ts",
        "src/core/password-generator.ts",
        "src/core/passphrase-generator.ts",
        "src/core/strength-estimator.ts",
        "src/web.ts",
        "src/sw.ts",
        "application/settings-repository.ts",
        "application/i18n-service.ts",
        "application/clipboard-service.ts",
        "application/update-service.ts",
        "electron/window-manager.ts",
        "electron/menu-builder.ts",
        "electron/ipc-controller.ts",
        "build/site-assembler.mts",
        "build/checksum-service.mts",
        "build/portable-zip-builder.mts",
        "build/winget-manifest-builder.mts",
        "scripts/sync-web.mts",
        "scripts/make-sbom.mts"
    ]) {
        assert.ok(fs.existsSync(path.join(root, modulePath)), `${modulePath} must exist`);
    }

    const ipc = fs.readFileSync(path.join(root, "types/shared/ipc.d.ts"), "utf8");
    const preload = fs.readFileSync(path.join(root, "preload.ts"), "utf8");
    for (const channel of ["clipboard:write-text", "settings:load", "settings:save"]) {
        assert.ok(ipc.includes(`"${channel}"`), `shared IPC contract must declare ${channel}`);
        assert.ok(preload.includes(`"${channel}"`), `preload.ts must invoke ${channel}`);
    }
    for (const channel of ["clipboard:cleared", "menu:generate", "menu:copy", "menu:settings"]) {
        assert.ok(ipc.includes(`"${channel}"`), `shared IPC contract must declare ${channel}`);
    }

    const core = workflows["core.yml"];
    assert.match(core, /run: npm run build/);
    assert.match(core, /run: npm run typecheck/);

    const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
    const sourceMap = fs.readFileSync(path.join(root, "docs", "source-map.md"), "utf8");
    for (const doc of [readme, sourceMap]) {
        assert.match(doc, /TypeScript 7\.1\.2/);
        assert.match(doc, /npm run typecheck/);
        assert.match(doc, /npm run build/);
    }
});

test("TypeScript sources avoid explicit any and share the clipboard adapter contract", () => {
    const files: string[] = ["main.ts", "preload.ts", "settings-store.ts"];
    for (const dir of ["src", "src/core", "application", "electron", "build", "scripts", "tests"]) {
        for (const name of fs.readdirSync(path.join(root, dir))) {
            if (/\.(?:ts|mts)$/.test(name)) files.push(path.join(dir, name).replace(/\\/g, "/"));
        }
    }
    // Built from parts so this guard file does not trip its own pattern.
    const EXPLICIT_ANY = new RegExp(
        [":\\s*any\\b", "<" + "any>", "\\bas\\s+any\\b", "\\bany\\s*\\[\\]", ",\\s*any\\s*>", "\\bany\\s*\\|"].join("|")
    );
    for (const file of files) {
        const lines = fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
        lines.forEach((line, index) => {
            const trimmed = line.trim();
            if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
            assert.doesNotMatch(line, EXPLICIT_ANY, `${file}:${index + 1}: explicit any is forbidden`);
        });
    }

    const coreTypes = fs.readFileSync(path.join(root, "types", "shared", "core.d.ts"), "utf8");
    const facades = fs.readFileSync(path.join(root, "types", "shared", "facades.d.ts"), "utf8");
    const policy = fs.readFileSync(path.join(root, "src", "clipboard-policy.ts"), "utf8");
    const service = fs.readFileSync(path.join(root, "application", "clipboard-service.ts"), "utf8");
    assert.match(coreTypes, /export interface ClipboardAdapter\b/, "ClipboardAdapter must have one shared declaration");
    assert.ok(!/interface ClipboardAdapter\b/.test(policy), "clipboard-policy must reuse the shared ClipboardAdapter");
    assert.ok(!/interface ClipboardAdapter\b/.test(service), "clipboard-service must reuse the shared ClipboardAdapter");
    assert.match(facades, /ClipboardAdapter/);
    assert.match(facades, /export interface TextTranslator\b/);
});
