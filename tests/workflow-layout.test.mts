import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflowDir = path.join(root, ".github", "workflows");
const read = (name: string) => fs.readFileSync(path.join(workflowDir, name), "utf8");

const core = read("core.yml");
const ci = read("ci.yml");
const build = read("build.yml");
const release = read("release.yml");
const macos = read("macos.yml");

// A job-level `if:` (4 spaces of indentation) makes GitHub Actions display a
// gray "skipped" check whenever the condition is false. The split keeps each
// workflow limited to jobs that unconditionally run for its trigger, so every
// check in a successful run is a real green check. Step-level `if:` lines are
// intentionally still allowed (8 spaces of indentation).
const JOB_LEVEL_IF = /^    if:/m;
const JOB_IDS = /^  ([a-z0-9-]+):$/gm;
const jobIds = (text: string) => {
    const jobsMarker = "\njobs:\n";
    const index = text.indexOf(jobsMarker);
    assert.notEqual(index, -1, "workflow must have a jobs section");
    const jobsSection = text.slice(index + jobsMarker.length);
    return [...jobsSection.matchAll(JOB_IDS)].map((match) => match[1]);
};

test("pull-request CI only calls the reusable core workflow", () => {
    assert.match(ci, /^on:\n  pull_request:\n    branches: \[main\]\n/m);
    assert.doesNotMatch(ci, /^\s+push:/m, "CI must not run on push");
    assert.doesNotMatch(ci, /^\s+(workflow_dispatch|tags):/m, "CI must not contain tag or manual-only triggers");
    assert.match(ci, /uses: \.\/\.github\/workflows\/core\.yml/);
    assert.deepEqual(jobIds(ci), ["core"]);
    assert.doesNotMatch(ci, JOB_LEVEL_IF);

    assert.match(core, /^on:\n  workflow_call:\n/m);
    assert.deepEqual(jobIds(core), ["test", "windows", "linux"]);
    assert.doesNotMatch(core, JOB_LEVEL_IF, "reusable core jobs must run for every caller");
});

test("main workflow runs every job shown on push to main and manual dispatch", () => {
    assert.match(build, /^on:\n  push:\n    branches: \[main\]\n  workflow_dispatch:\n/m);
    assert.doesNotMatch(build, /^\s+pull_request:|^\s+tags:/m);
    assert.match(build, /uses: \.\/\.github\/workflows\/core\.yml/);
    assert.deepEqual(jobIds(build), ["core", "windows-arm64", "linux-arm64", "flatpak", "pages"]);
    assert.doesNotMatch(build, JOB_LEVEL_IF);
    assert.match(build, /needs: \[core, windows-arm64, linux-arm64, flatpak\]/);
});

test("tag release workflow runs every job shown for v* tags", () => {
    assert.match(release, /^on:\n  push:\n    tags: \["v\*"\]\n/m);
    assert.doesNotMatch(release, /^\s+pull_request:|^\s+branches:|^\s+workflow_dispatch:|^\s+schedule:/m);
    assert.match(release, /uses: \.\/\.github\/workflows\/core\.yml/);
    assert.deepEqual(jobIds(release), ["core", "windows-arm64", "linux-arm64", "flatpak", "release"]);
    assert.doesNotMatch(release, JOB_LEVEL_IF);
    assert.match(release, /needs: \[core, windows-arm64, linux-arm64, flatpak\]/);
});

test("manual macOS workflow is separate and contains only the macOS job", () => {
    assert.match(macos, /^on:\n  workflow_dispatch:\n/m);
    assert.doesNotMatch(macos, /^\s+(pull_request|push|tags|branches):/m);
    assert.deepEqual(jobIds(macos), ["macos"]);
    assert.doesNotMatch(macos, JOB_LEVEL_IF);
});

test("only the main workflow deploys Pages and only the tag workflow creates releases", () => {
    assert.match(build, /^  pages:$/m);
    assert.doesNotMatch(build, /^  release:$/m);
    assert.match(release, /^  release:$/m);
    assert.doesNotMatch(release, /^  pages:$/m);
    for (const [name, text] of Object.entries({ core, ci, macos })) {
        assert.doesNotMatch(text, /^  pages:$|^  release:$/m, `${name} must not contain Pages or Release jobs`);
    }
});
