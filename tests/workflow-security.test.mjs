import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflowDir = path.join(root, ".github", "workflows");
const workflowFiles = fs.readdirSync(workflowDir).filter((name) => /\.ya?ml$/.test(name));
const workflows = Object.fromEntries(workflowFiles.map((name) => [name, fs.readFileSync(path.join(workflowDir, name), "utf8")]));
const dependabot = fs.readFileSync(path.join(root, ".github", "dependabot.yml"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

const EXTERNAL_ACTION = /^\s*(?:-\s+)?uses:\s+([A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+)@([^\s#]+)(?:\s+#\s*(\S+))?/;

test("all workflow, Dependabot, and builder YAML files parse with the expected structure", () => {
    for (const [name, text] of Object.entries(workflows)) {
        const doc = yaml.load(text);
        assert.ok(doc && typeof doc === "object" && !Array.isArray(doc), `${name}: must be a YAML mapping`);
        assert.ok(doc.jobs && typeof doc.jobs === "object", `${name}: must declare jobs`);
        for (const [jobId, job] of Object.entries(doc.jobs)) {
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

    const dependabotDoc = yaml.load(dependabot);
    assert.equal(dependabotDoc.version, 2);
    assert.ok(Array.isArray(dependabotDoc.updates) && dependabotDoc.updates.length === 2);

    const builderDoc = yaml.load(fs.readFileSync(path.join(root, "electron-builder.yml"), "utf8"));
    assert.ok(builderDoc.electronFuses && typeof builderDoc.electronFuses === "object");
    assert.equal(builderDoc.asar, true);
    for (const required of ["main.js", "preload.js", "settings-store.js", "application/**/*.js", "electron/**/*.js", "src/**/*"]) {
        assert.ok(builderDoc.files.includes(required), `electron-builder.yml must package ${required}`);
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

    const prettierConfig = JSON.parse(fs.readFileSync(path.join(root, ".prettierrc.json"), "utf8"));
    assert.equal(prettierConfig.endOfLine, "lf");
    assert.equal(prettierConfig.trailingComma, "none");
    assert.equal(prettierConfig.printWidth, 140);
    assert.ok(
        prettierConfig.overrides.some((entry) => entry.files.includes("src/i18n.js") && entry.options.printWidth === 200),
        "src/i18n.js must keep a wider print width so translations are not reflowed"
    );

    const ignore = fs.readFileSync(path.join(root, ".prettierignore"), "utf8");
    for (const pattern of ["package-lock.json", "src/wordlist.js", "website/app/", "website/download.html", "winget-manifests/"]) {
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

test("TypeScript foundation is strict, boundary-scoped, and enforced in CI", () => {
    assert.match(pkg.scripts.typecheck, /\btsc -p tsconfig\.main\.json\b/);
    assert.match(pkg.scripts.typecheck, /\btsc -p tsconfig\.renderer\.json\b/);
    assert.match(pkg.scripts.typecheck, /\btsc -p tsconfig\.build\.json\b/);
    assert.match(pkg.devDependencies.typescript, /^\d+\.\d+\.\d+$/);

    const readJson = (name) => JSON.parse(fs.readFileSync(path.join(root, name), "utf8"));
    const base = readJson("tsconfig.base.json");
    const baseOptions = base.compilerOptions;
    for (const option of ["strict", "noImplicitAny", "strictNullChecks", "allowJs", "checkJs", "noEmit"]) {
        assert.equal(baseOptions[option], true, `tsconfig.base.json: compilerOptions.${option} must be true`);
    }

    const main = readJson("tsconfig.main.json");
    const mainOptions = main.compilerOptions;
    assert.equal(main.extends, "./tsconfig.base.json");
    assert.equal(mainOptions.module, "NodeNext");
    assert.equal(mainOptions.moduleResolution, "NodeNext");
    assert.deepEqual(mainOptions.lib, ["ES2024"]);
    assert.ok(mainOptions.types.includes("node"), "Electron main scope must include Node.js types");
    for (const entry of [
        "main.js",
        "preload.js",
        "settings-store.js",
        "application/**/*.js",
        "electron/**/*.js",
        "types/shared/**/*.d.ts",
        "types/main/**/*.d.ts"
    ]) {
        assert.ok(main.include.includes(entry), `tsconfig.main.json must include ${entry}`);
    }
    assert.ok(!main.include.some((entry) => entry.includes("renderer")), "Electron main config must not include renderer files");

    const renderer = readJson("tsconfig.renderer.json");
    const rendererOptions = renderer.compilerOptions;
    assert.equal(renderer.extends, "./tsconfig.base.json");
    assert.equal(rendererOptions.module, "preserve");
    assert.ok(rendererOptions.lib.includes("DOM"), "renderer scope must include DOM types");
    assert.deepEqual(rendererOptions.types, [], "renderer scope must not include Node.js types");
    for (const entry of [
        "src/core.js",
        "src/core/*.js",
        "src/clipboard-policy.js",
        "src/i18n.js",
        "src/renderer.js",
        "types/shared/**/*.d.ts",
        "types/renderer/**/*.d.ts"
    ]) {
        assert.ok(renderer.include.includes(entry), `tsconfig.renderer.json must include ${entry}`);
    }
    for (const forbidden of ["main.js", "preload.js", "settings-store.js"]) {
        assert.ok(!renderer.include.includes(forbidden), `renderer config must not include ${forbidden}`);
    }

    const build = readJson("tsconfig.build.json");
    const buildOptions = build.compilerOptions;
    assert.equal(build.extends, "./tsconfig.base.json");
    assert.equal(buildOptions.module, "NodeNext");
    assert.equal(buildOptions.moduleResolution, "NodeNext");
    assert.deepEqual(buildOptions.lib, ["ES2024"]);
    assert.ok(buildOptions.types.includes("node"), "build scope must include Node.js types");
    for (const entry of ["build/**/*.mjs", "types/shared/**/*.d.ts"]) {
        assert.ok(build.include.includes(entry), `tsconfig.build.json must include ${entry}`);
    }
    for (const forbidden of ["main.js", "preload.js", "settings-store.js", "src/renderer.js"]) {
        assert.ok(!build.include.includes(forbidden), `build config must not include ${forbidden}`);
    }

    const rootConfig = readJson("tsconfig.json");
    assert.deepEqual(rootConfig.references.map((reference) => reference.path).sort(), [
        "./tsconfig.build.json",
        "./tsconfig.main.json",
        "./tsconfig.renderer.json"
    ]);

    for (const declaration of [
        "types/shared/ipc.d.ts",
        "types/shared/settings.d.ts",
        "types/shared/core.d.ts",
        "types/shared/core-modules.d.ts",
        "types/main/globals.d.ts",
        "types/renderer/globals.d.ts"
    ]) {
        assert.ok(fs.existsSync(path.join(root, declaration)), `${declaration} must exist`);
    }

    for (const modulePath of [
        "src/core/constants.js",
        "src/core/secure-random.js",
        "src/core/charset-policy.js",
        "src/core/entropy-calculator.js",
        "src/core/password-generator.js",
        "src/core/passphrase-generator.js",
        "src/core/strength-estimator.js",
        "application/settings-repository.js",
        "application/i18n-service.js",
        "application/clipboard-service.js",
        "application/update-service.js",
        "electron/window-manager.js",
        "electron/menu-builder.js",
        "electron/ipc-controller.js",
        "build/site-assembler.mjs",
        "build/checksum-service.mjs",
        "build/portable-zip-builder.mjs",
        "build/winget-manifest-builder.mjs"
    ]) {
        assert.ok(fs.existsSync(path.join(root, modulePath)), `${modulePath} must exist`);
    }

    const ipc = fs.readFileSync(path.join(root, "types/shared/ipc.d.ts"), "utf8");
    const preload = fs.readFileSync(path.join(root, "preload.js"), "utf8");
    for (const channel of ["clipboard:write-text", "settings:load", "settings:save"]) {
        assert.ok(ipc.includes(`"${channel}"`), `shared IPC contract must declare ${channel}`);
        assert.ok(preload.includes(`"${channel}"`), `preload.js must invoke ${channel}`);
    }
    for (const channel of ["clipboard:cleared", "menu:generate", "menu:copy", "menu:settings"]) {
        assert.ok(ipc.includes(`"${channel}"`), `shared IPC contract must declare ${channel}`);
    }

    const core = workflows["core.yml"];
    assert.match(core, /run: npm run typecheck/);

    const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
    const sourceMap = fs.readFileSync(path.join(root, "docs", "source-map.md"), "utf8");
    for (const doc of [readme, sourceMap]) {
        assert.match(doc, /TypeScript 7\.1\.2/);
        assert.match(doc, /npm run typecheck/);
    }
});
