# 2 Password — Changelog

All notable changes to the project are documented in this file. The project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Security

- Upgraded the only outdated direct dependency, `js-yaml` 4.3.3 → 5.6.1 (exact pin, 0 audit vulnerabilities) and removed the local ambient `types/shared/js-yaml.d.ts` because js-yaml 5 ships its own TypeScript declarations; the workflow/manifest YAML tests now use `import * as yaml from "js-yaml"`. Verified every other direct dependency is at its latest dist-tag (`typescript` 7.1.2, `electron` 45.8.2, `electron-builder` 26.18.0, `eslint` 10.17.0, `@eslint/js` 10.0.1, `prettier` 3.10.3, `globals` 17.15.1, `@babel/core` 8.1.9, `@babel/eslint-parser` 8.1.8, `electron-updater` 6.8.11).
- Hardened i18n interpolation: placeholder names are regex-escaped and replacement values are inserted through a function so `$&`/`$1`/`$$` sequences stay literal and malicious keys cannot throw or act as regex patterns.
- Fixed a `ClipboardService` race: concurrent `copyText` calls are serialized so a slower older write cannot resolve after a newer copy and cancel or overwrite the newer pending auto-clear timer; `clipboardService.dispose()` now also runs during application shutdown.
- Hardened update handling: `UpdateService.setup()` is idempotent (handlers are registered once), dialog rejections in the async `update-available`/`update-downloaded` handlers are caught and logged instead of becoming unhandled rejections, and updater error details are clipped with control characters flattened.
- Hardened Electron lifecycle and request policy: `IpcController.register()` is idempotent; `WindowManager` reuses a live main window instead of replacing its reference and catches `loadFile` rejections; packaged launches also strip `--inspect`/`--inspect-brk`; renderer requests allow `file://` only inside the resolved application directory, keep `data:` URLs, and allow `devtools://` only in development mode.
- Hardened settings and input validation: `SettingsStore` rejects symlinked settings files on read, requires real finite numbers for window bounds, rejects trailing junk in integer strings (`"20abc"`), and respects custom defaults for `mode`; core `clampInt` and renderer settings use the same strict integer parsing; `PassphraseGenerator` rejects wordlists with empty or non-string entries.
- Hardened the PWA service worker: only successful same-origin (`basic`) responses are cached, cache writes complete within the fetch lifetime, and the offline `index.html` fallback is used only for navigations (failed assets return a network error instead of HTML). `src/renderer.ts` now throws a clear error for missing required DOM elements, guards the fallback copy path with `try/finally`, and prevents a late browser clipboard write from cancelling a newer pending clear.
- Hardened `scripts/winget-install-local.mts`: malformed percent-encoded request URLs return HTTP 400 instead of crashing the local server, and `--installer`/`--version` without a value fail with a clear error.
- Hardened clipboard auto-clear with a shared policy module (`src/clipboard-policy.js`): the clipboard is read first and cleared only when its text exactly matches the item copied by the app. Replaced or unverifiable content is left untouched.
- Desktop: the 60-second timer and graceful quit (`before-quit`) now verify the current clipboard before clearing; quitting while a clear is pending is deferred briefly for the check instead of clearing blindly, and disabling auto-clear cancels a pending clear.
- PWA: the timer calls `navigator.clipboard.readText()` before writing an empty string. If the API is unavailable, the page is unfocused, or permission is denied, nothing is written and the interface reports that auto-clear could not be completed.
- Updated the copy hints in all ten languages (`copyAutoClearNote`, new `copyWebAutoClearNote` and `copyClipboardNotClearedNote`) and the landing-page/README wording to describe verified auto-clear accurately.
- Added `tests/clipboard-policy.test.mjs` (including checks that production code never clears the desktop clipboard or writes an empty PWA clipboard outside the policy), plus desktop E2E scenarios for user-replaced clipboard and graceful quit. Bumped the Service Worker cache to `twopassword-web-v4` to ship `clipboard-policy.js`.
- Retired the Legacy Windows 7/8/8.1 build based on end-of-life Electron 22.3.27: removed it from the Windows CI build, artifact upload, and provenance attestation; dropped the `dist:legacy` script, the Legacy portable ZIP target, Legacy site-assembly rules, Legacy manifest and checksum rows, the landing/download page card, links, OS profile and FAQ claims, Legacy runtime update/about branches, and the three Legacy strings from all 10 language dictionaries (`menuUpdatesUnavailable` now describes packaged-build-only updates). `electron-builder.legacy.yml` is retained only as a clearly marked historical reference; historical `v1.2.0` release assets are unchanged.
- Updated `README.md`, `SECURITY.md`, `docs/source-map.md`, and `website/README.md` to document that Windows 7/8/8.1 is retired and unsupported, and added `tests/legacy-retirement.test.mjs` to guard against Legacy artifacts, links, profiles, runtime branches, or translations returning.
- Hardened the packaged Electron runtime with fuses in `electron-builder.yml`: disabled `runAsNode`, `NODE_OPTIONS`, and `--inspect`, enabled cookie encryption, restricted loading to `app.asar`, enabled embedded ASAR integrity validation, and disabled the browser-process V8 snapshot fuse (`grantFileProtocolExtraPrivileges` intentionally stays enabled while the UI is loaded from `file://`).
- Extended `webPreferences` hardening (`webviewTag`, `nodeIntegrationInWorker`, `nodeIntegrationInSubFrames`, `navigateOnDragDrop`, `safeDialogs`, `enableWebSQL`), denied sub-frame navigation, device permissions, popups, webviews, and redirects, blocked DevTools shortcuts in packaged builds, ignored `--dev` in packaged builds, and stripped Chromium remote-debugging switches from packaged launches. Auto-updates now reject prereleases and downgrades.
- Hardened `SettingsStore`: 64 KB file cap, exclusive random-suffix temp files with `0600` permissions (directory `0700` on POSIX), `fsync` before atomic rename, defensive copies, unknown-key/prototype-pollution-resistant sanitization, and type-safe integer parsing.
- Fixed `secureRandomIndex` so non-integer, negative, or `> 2^32` bounds throw `RangeError` instead of biasing selection or hanging; `0`/`1` still return `0`.
- Fixed renderer bugs: the strength-check input is now masked together with the generated password, batch size changes trim stale rows, `checkInput` is bounded to 1024 characters, and two ESLint `no-useless-assignment` issues were removed.
- CI now audits all dependencies (`npm audit --audit-level=high`) and adds pull-request Dependency Review (high/critical, read-only token), weekly grouped Dependabot updates, CycloneDX SBOM generation/upload, and `persist-credentials: false` on every checkout.
- Hardened `scripts/make-sbom.mjs` against environment-controlled path injection (the CodeQL high-severity finding on PR #17): npm CLI discovery ignores `npm_execpath` and only checks fixed paths relative to the running Node installation or standard POSIX prefixes, and `--out` paths outside the project root are rejected. `tests/sbom-builder.test.mjs` covers SBOM output validation, traversal rejection, and verifies a malicious `npm_execpath` is never executed.
- Fixed PR-M4 cross-platform and CI guards: `WinGetManifestBuilder` now prefers an explicit `--repo-full` over `GITHUB_REPOSITORY`; `electron-builder.yml` packages the new `application/` and `electron/` runtime directories; the browser-global core test is asserted inside the Electron E2E run instead of executing repository source in `node:vm` (resolves a CodeQL code-injection alert).
- Removed retired-build wording from the public landing and download pages (`website/index.html`, `website/download.html`) and user-facing support docs (`README.md`, `SECURITY.md`, `docs/source-map.md`): the pages contain no "Legacy" or "Electron 22" labels and keep only the neutral "Windows 7/8/8.1 is no longer supported" notice. `tests/legacy-retirement.test.mjs` now asserts that absence. Historical `CHANGELOG.md` entries, the internal `electron-builder.legacy.yml` reference and file/test names, and the EFF wordlist are unchanged.

### Changed

- Cleaned up the TypeScript codebase with no behavior change: removed every explicit `any` from production sources, build scripts, and tests; typed UMD roots as `typeof globalThis` with a single fallback cast; centralized shared contracts in `types/shared/` (`ClipboardAdapter` in `core.d.ts`, plus `ClipboardPolicyStatus`, `TextTranslator`, and `I18nModule.normalize` in `facades.d.ts`); declared the published renderer/PWA globals in `types/renderer/globals.d.ts`; replaced status/error casts with literal typing and `unknown` narrowing in `ClipboardService`, `UpdateService`, `ClipboardPolicy`, `I18nService`, and `MenuBuilder`; removed the redundant `coreParts` alias from `src/core.ts`; and typed the CDP harnesses in `scripts/screenshots.mts` and `tests/desktop.e2e.mts`. Added a guard in `tests/workflow-security.test.mts` that forbids explicit `any` in TypeScript sources and verifies shared clipboard/translator contract reuse; all 142 tests pass with 0 failures and 4 environment/POSIX skips.
- Marked the generated PWA output under `website/app/**` as `linguist-generated=true linguist-detectable=false` in `.gitattributes` so GitHub's language statistics count the TypeScript sources instead of the synced compiled JavaScript runtime once the migration reaches the default branch; added a guard in `tests/workflow-security.test.mts`.
- Added regression tests for the hardening pass: i18n metacharacter/literal interpolation, serialized clipboard writes, idempotent update setup and contained dialog failures, idempotent IPC registration, single-window reuse and `loadFile` rejection logging, strict bounds/integer/mode sanitization, symlink rejection (POSIX), strict core `clampInt`/wordlist validation, updated Electron request-allowlist and switch guards, and service-worker cache restrictions.
- Migrated the entire project from JavaScript to TypeScript: Electron main/preload/settings, `application/`, `electron/`, the shared core modules, renderer/PWA browser scripts (`src/renderer.ts`, `src/web.ts`, `src/sw.ts`, `src/i18n.ts`, `src/clipboard-policy.ts`, `src/wordlist.ts`), `build/`, `scripts/`, and `tests/` are now `.ts`/`.mts` sources. `npm run build` compiles all four strict scopes (`main`, `renderer`, `build`, `test`) with `tsc -p` to runnable `.js`/`.mjs` files beside the sources; compiled output is gitignored and excluded from Prettier/ESLint, and `prepare`/`prestart`/`pretest`/`pre*` hooks rebuild it automatically. `website/app/` keeps tracked, synced copies of the compiled PWA runtime, and `scripts/sync-web.mts` skips TypeScript sources and source maps. No runtime behavior changed and all existing public APIs, facades, and script exports are preserved.
- Added the TypeScript 7.1.2 check-mode foundation while keeping runtime files as directly runnable JavaScript for Electron and the PWA: `tsconfig.base.json` enables `strict`, `noImplicitAny`, `strictNullChecks`, `allowJs`, `checkJs`, and `noEmit`; `tsconfig.main.json` (Node.js types, no DOM, `NodeNext`) and `tsconfig.renderer.json` (DOM types, no Node.js types, `preserve` modules) isolate the process boundaries. Shared IPC/settings/core contracts live in `types/shared/`, with separate `types/main/` and `types/renderer/` globals, and the runtime JavaScript files carry JSDoc annotations without behavior changes.
- Refactored `src/core.js` into OOP classes (`SecureRandom`, `CharsetPolicy`, `EntropyCalculator`, `PasswordGenerator`, `PassphraseGenerator`, `StrengthEstimator`) and `settings-store.js` into a `SettingsStore` class while keeping the existing functional/factory APIs and regenerating `website/app/`.
- PR-M4 modular architecture (Strangler Pattern: all existing entry points, script exports, and facades remain operational):
    - **Core**: `src/core.js` is now a thin public `PasswordCore` facade over seven focused UMD modules in `src/core/` (`constants.js`, `secure-random.js`, `charset-policy.js`, `entropy-calculator.js`, `password-generator.js`, `passphrase-generator.js`, `strength-estimator.js`) exposing `PasswordGenerator`, `PassphraseGenerator`, `StrengthEstimator`, and `EntropyCalculator`. `src/index.html` loads these modules before `core.js`; `scripts/sync-web.mjs` copies `src/core/` to `website/app/core/`, and the PWA cache is bumped to `twopassword-web-v5` with the seven modules listed before `core.js`.
    - **Application services**: added `application/settings-repository.js` (`SettingsRepository`), `application/i18n-service.js` (`I18nService`), `application/clipboard-service.js` (`ClipboardService`), and `application/update-service.js` (`UpdateService`) for settings persistence, localization, verified clipboard auto-clear, and safe update flows.
    - **Electron adapters**: `main.js` is now a composition root that wires `electron/window-manager.js` (`WindowManager`), `electron/menu-builder.js` (`MenuBuilder`), and `electron/ipc-controller.js` (`IpcController`), retaining the hardened window, navigation, permission, and IPC behavior; array settings patches are rejected as non-objects.
    - **Build layer**: added `build/site-assembler.mjs` (`SiteAssembler`), `build/checksum-service.mjs` (`ChecksumService`), `build/portable-zip-builder.mjs` (`PortableZipBuilder`), and `build/winget-manifest-builder.mjs` (`WinGetManifestBuilder`), with the `scripts/*.mjs` files kept as thin backward-compatible wrappers re-exporting the historical symbols.
    - Added `tests/core-modules.test.mjs`, `tests/application-services.test.mjs`, `tests/electron-modules.test.mjs`, and `tests/build-modules.test.mjs`; updated the hardening, clipboard-policy, legacy-retirement, site, and workflow-security guards for the moved code without weakening them.
- Added deterministic property/fuzz tests (`tests/core-fuzz.test.mjs`), Electron/CI hardening tests (`tests/hardening.test.mjs`, `tests/workflow-security.test.mjs`), SBOM builder tests (`tests/sbom-builder.test.mjs`), and extended settings-store and desktop E2E coverage.
- Updated `README.md`, `SECURITY.md`, and `docs/source-map.md` for the hardened runtime, OOP modules, SBOM/lint commands, workflows, and test coverage.

### Documentation

- Corrected the "How do I uninstall the app later?" FAQ on both landing pages (and the README uninstall step) to cover Windows 10/11, Windows 7/8/8.1, portable EXE/ZIP, Linux packages (DEB, RPM, openSUSE, pacman, Flatpak, AppImage, tar.gz), the web app (PWA), macOS, and removal of the local `settings.json` data folder.
- Added [`SECURITY.md`](SECURITY.md) with supported versions, private vulnerability reporting through GitHub Security Advisories, scope, and a security model summary, and linked it from the README.
- Clarified on the landing pages and in the README that checksums and sizes are regenerated on every site build from the files served by that build, while tagged GitHub Release assets ship their own `SHA256SUMS.txt`.
- Updated `website/README.md` (download sizes are now refreshed automatically; PWA manifest `lang: en`, `dir: ltr`) and removed the local machine path from `docs/source-map.md`.

### Build & CI

- TypeScript migration build and guards: `tsconfig.base.json` now enables `noUnusedLocals` alongside `strict`, `noImplicitAny`, `strictNullChecks`, and `noEmitOnError`; the four scope configs emit JavaScript (`tsconfig.test.json` added for tests); `electron-builder.yml` packages only compiled runtime `.js` files; `eslint.config.mjs` lints `.ts`/`.mts` through `@babel/eslint-parser` with its TypeScript parser plugin; CI workflows (`core.yml`, `build.yml`, `release.yml`, `macos.yml`) run `npm run build` before checks, packaging, site assembly, and releases; and `tests/workflow-security.test.mts` guards the full-migration configuration, declarations, module presence, CI steps, and documentation.
- Modernized the toolchain: `.nvmrc` pins Node.js 26, `engines` requires Node.js 24+/npm 11+, `packageManager` pins npm 11.21.3, GitHub Actions runs on Node.js 26, and ESLint 10 (`eslint.config.mjs`, `npm run lint`) runs in CI.
- Added the exact `typescript@7.1.2` devDependency, `npm run typecheck`, a `Type-check Electron main and renderer` step in the reusable `test` job, and guards in `tests/workflow-security.test.mjs` for the strict compiler flags, separate main/renderer scopes, shared IPC channels, CI step, and TypeScript documentation; regenerated `website/app/` with `npm run sync:web`.
- Extended the TypeScript 7.1.2 check-mode foundation for PR-M4: added `tsconfig.build.json` (`NodeNext`, ES2024, Node.js types) for `build/**/*.mjs`, included `application/**/*.js` and `electron/**/*.js` in `tsconfig.main.json`, included `src/core/*.js` in `tsconfig.renderer.json`, added `types/shared/core-modules.d.ts`, and made `npm run typecheck` run all three scopes. ESLint now covers `build/**/*.mjs`, and `tests/workflow-security.test.mjs` guards the new includes, build scope, module files, and test registrations.
- Added Prettier 3.10.3 (`.prettierrc.json`, `.prettierignore`, `npm run format`, `npm run format:check`) and enforced it in the reusable `test` job; formatted JavaScript/MJS, JSON, YAML, and Markdown files, regenerated `website/app/` with `npm run sync:web`, and excluded generated data, lockfiles, and static HTML/CSS from the formatting scope.
- Added actionlint 1.7.12 to the reusable `test` job, downloaded from the official release and verified against its pinned SHA-256 (`8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8`); extended `tests/workflow-security.test.mjs` to guard the Prettier/actionlint configuration, CI steps, and toolchain documentation, and documented the ESLint 10 flat config, Prettier scope, and actionlint workflow in `README.md` and `docs/source-map.md`.
- Stabilized tests after the formatting pass: the passphrase property test now filters hyphenated dictionary words when testing `-` separators, and the frozen-preload assertion accepts Prettier's multi-line `exposeInMainWorld(...)` layout.
- Updated GitHub Actions to SHA-pinned releases: `actions/checkout` v7.0.1, `actions/upload-artifact` v7.0.2, `actions/attest-build-provenance` v4.2.2, `actions/deploy-pages` v5.0.1, `softprops/action-gh-release` v3.1.1, plus `actions/dependency-review-action` v5.0.1 and CodeQL action v4.
- Added `scripts/make-sbom.mjs` (`npm run sbom`) using `npm sbom --sbom-format=cyclonedx`, configured `.github/dependabot.yml`, added `.github/workflows/dependency-review.yml` (pull requests only), and added `tests/workflow-security.test.mjs` to guard SHA pinning, read-only permissions, concurrency, safe triggers, and checkout credential hygiene.
- Split GitHub Actions into focused workflows so successful runs no longer list gray skipped jobs: `.github/workflows/ci.yml` (pull requests, calling the reusable `.github/workflows/core.yml` with `test`, `windows`, and `linux`), `.github/workflows/build.yml` (pushes to `main` and manual dispatch from `main`: core + Windows ARM64 + Linux ARM64 + Flatpak + Pages), `.github/workflows/release.yml` (`v*` tags: core + Windows ARM64 + Linux ARM64 + Flatpak + GitHub Release), and `.github/workflows/macos.yml` (manual `workflow_dispatch` macOS build). Added `tests/workflow-layout.test.mjs` to guard the split and the absence of job-level skip conditions.
- `scripts/assemble-site.mjs` now refreshes every download size label on `index.html` and `download.html` (hero button, platform cards, FAQ copy, call-to-action, and the `PROFILES` script data) from the assembled artifacts, fixing the drift where the live Pages build showed 109 MB / 89 MB in static labels while its checksum table showed 110 MB / 88 MB; added a regression test in `tests/site.test.mjs`.
- Pinned the `actions/checkout` and `github/codeql-action` steps in the disabled `.github/workflows/codeql.yml` to commit SHAs, matching the rest of the workflows.
- Fixed the `npm test` script to run the five test files explicitly so the suite works on Node.js 22 CI runners (passing a directory argument failed on Node.js 22).
- Split the workflow into a `pages` job (GitHub Pages, deployed from `main` only) and a `release` job (creates the public GitHub Release for `v*` tags outside the protected `github-pages` environment).
- Published the first public GitHub Release [`v1.2.0`](https://github.com/GoCraft-sketch/2-Password/releases/tag/v1.2.0) with English-built Windows installers and portables (x64, ARM64, Legacy), portable ZIPs, Linux x64/ARM64 packages (AppImage, DEB, RPM, pacman, tar.gz, Flatpak), `SHA256SUMS.txt`, `downloads.json`, and `latest.yml`.
- Synchronized `website/downloads/SHA256SUMS.txt`, `website/downloads/downloads.json`, the landing-page checksum tables and download sizes, and the WinGet installer SHA-256 with the files attached to the `v1.2.0` release.
- Made the `macos` GitHub Actions job opt-in (`ENABLE_MACOS` repository variable or manual `workflow_dispatch`) so GitHub-hosted macOS arm64 runner capacity cancellations no longer mark every run as failed or delay the Pages and Release jobs; macOS users can use the PWA meanwhile.
- Added a site test asserting that the WinGet manifest installer URL and SHA-256 stay in sync with `website/downloads/downloads.json` and `SHA256SUMS.txt`.

### English Repository Release

- Translated the entire repository to English: source comments, UI shell markup, README, CHANGELOG, docs, scripts, CI workflow, tests, website pages, PWA manifest, and installer branding bitmaps; the app retains its 10-language interface and dictionaries (including Arabic RTL).
- Regenerated `website/app-screenshot.png`, `website/app/screenshot-wide.png`, and `website/app/screenshot-mobile.png` from the English interface via `npm run screenshots`.
- Replaced the legacy Arabic `docs/screenshot.png` with an English capture, extended `scripts/screenshots.mjs` to generate the English documentation gallery in `docs/screenshots/`, and added the hero banner (`docs/banner.png`) and architecture diagram (`docs/architecture.svg` + `docs/architecture.png`).
- Added shields.io badges plus the Screenshots and Architecture sections to `README.md`, updated the project structure, and pointed `package.json`, `electron-builder.yml`, README, and WinGet manifests to `GoCraft-sketch/2-Password`.

### WinGet Distribution

- **Local installation via WinGet**: added `scripts/winget-install-local.mjs` (and the `npm run winget:install` command), which generates a temporary WinGet manifest, serves `2 Password Setup.exe` over a local HTTP server on `127.0.0.1`, then runs `winget install --manifest` with SHA-256 verification. Version 1.2.0 was actually installed this way, and the installed executable matched the `win-unpacked` build (checksum `77152FED…`). Requires enabling `winget settings --enable LocalManifestFiles` once with administrator privileges.
- Updated `scripts/winget-manifests.mjs` to be programmatically callable (`generateManifests`) and to support `--installer-url`, and generated the manifests in `winget-manifests/manifests/a/Abdo/TwoPassword/1.2.0` and validated them with `winget validate` (passed). Publishing to the public WinGet catalog requires a real public GitHub Releases page and then a Pull Request to `microsoft/winget-pkgs`.
- Updated `README.md` and `docs/source-map.md` with local and public WinGet instructions.

## [1.2.0] — 2026-12-20

### Languages and Interface

- Support for **10 complete languages**: Arabic (RTL), English, Chinese, German, Turkish, French, Tunisian (RTL), Spanish, Hindi, Esperanto — with an independent dictionary for each language (132 keys) and native names in each language's script.
- Replaced the text language-toggle button with a **globe** button that opens a vertical dropdown menu showing each language's flag (SVG), its native name, and a ✓ mark for the current language; it automatically aligns itself with the interface direction (RTL/LTR).
- Automatic page direction: only `ar` and `ar-TN` are right-to-left; all other languages are left-to-right.
- Keyboard support inside the menu: ArrowUp/ArrowDown, Home/End, Enter/Space to select, Esc to close and restore focus, Tab to close, and clicking outside the menu.
- Localized the native application menus (macOS) and the "About" window in all ten languages via `i18n` in the main process.
- Accept `tn` and `aeb` as aliases for `ar-TN` when reading settings, while rejecting any unknown language and falling back to Arabic.
- Added `src/flags/` (10 SVG flags + flag-icons license) and fallback fonts for Chinese and Hindi in `styles.css`.

### Platforms and Build

- Expanded `electronLanguages` to `ar, en-US, zh-CN, de, tr, fr, es, hi` (the available Chromium packs), and expanded the NSIS installer languages to `ar_SA, en_US, zh_CN, de_DE, fr_FR, es_ES, tr_TR`.
- Updated `sync-web.mjs` to copy the `flags/` folder to `website/app/flags/`.
- Fixed the window size (760×600) in the main process against any programmatic resize attempt via `window.resizeTo`, while keeping `resizable:false` and `maximizable:false`.
- Upgraded the Service Worker to `twopassword-web-v3` and added the ten flags to `APP_SHELL` so they are cached for offline operation.
- **Installer branding (Windows NSIS)**: use the application's own logo as the icon for the installer, uninstaller, and header icon (`installerIcon`, `uninstallerIcon`, and `installerHeaderIcon`) instead of the default NSIS icons.
- Added a sidebar wizard strip (164×314) and page header (150×57) carrying the application logo and the name "2 Password" on the finish page and uninstall pages instead of the default NSIS graphics, along with the generation script `scripts/make-installer-brand.ps1` and tests in `tests/installer-brand.test.mjs`.
- **Application logo in the browser download window**: converted the 16–128 frames of `assets/icon.ico` from PNG to uncompressed 32bpp DIB (keeping the 256 frame as PNG) via `scripts/make-icon.ps1`, because Chromium-based browsers (Chrome, Brave, and Edge) ignore PNG frames when extracting the icon of an exe file and show the generic exe icon in the download history and download bubble. Now the padlock logo appears after the download completes instead of the generic icon, with a test in `tests/installer-brand.test.mjs`.
- **Compressed ZIP archive for direct download**: added `scripts/make-portable-zips.mjs` (and the `npm run zip:win` command), which compresses the `win-unpacked` folders into `dist/win-modern/2-Password-1.2.0-win-x64.zip` and `dist/win-legacy/2-Password-Legacy-1.2.0-win-x64.zip`; extracting gives the complete application and `2 Password.exe` runs without installation. `scripts/assemble-site.mjs` collects the two files under the names `2-Password-Portable.zip` and `2-Password-Legacy-Portable.zip` with SHA-256 checksums, with ZIP download buttons in the Windows cards on both sites and an FAQ about the compressed archive, and updated `tests/site.test.mjs` and `.github/workflows/build.yml` (the `npm run zip:win` step) to upload the ZIP files among the CI and release artifacts. (The built-in `zip` target in electron-builder was excluded because it uses 7za at maximum compression and takes a very long time.)
- Updated the SHA-256 checksums for the installers and portable builds (modern and Legacy) in `website/index.html`, `website/download.html`, and `website/downloads/downloads.json` after rebuilding.
- Updated the landing and download pages (`website/index.html` and `website/download.html`) with the update content: a "New download files" banner explaining the installer logo branding and the browser download-window logo, an updated description for the Windows card, a new FAQ about the logo appearing in the installer and download, and corrected fixed sizes (110 MB for the modern installer, 99 MB for the portable, 62 MB for Legacy Portable, 114 MB for the tar.gz archive) with a test in `tests/site.test.mjs` preventing the old sizes from remaining.

### Tests and Documentation

- New tests `tests/i18n.test.mjs`: language order, native names, and flags, normalization, RTL/LTR direction, completeness of the ten dictionaries and placeholder matching, font checks, and applying translations to the DOM.
- Updated `tests/desktop.e2e.mjs`: opening the language menu from the globe button, loading the ten flags, native names and codes, switching all ten languages and their direction and title, keyboard navigation, and stabilizing the clipboard tests.
- Updated `tests/settings-store.test.mjs` and `tests/site.test.mjs` for the ten languages, flags, version 1.2.0, and Service Worker v3.
- Updated the landing and download pages, `README.md`, and `website/README.md` for the ten languages and version 1.2.0.

## [1.1.0] — 2026-12-19

### Generator and Evaluation

- Added **passphrases (Diceware)** using the full EFF list (7,776 words) with a choice of 3–10 words and space, hyphen, or dot separators, and 12.9 bits per word.
- Guaranteed at least one character from each enabled character set, with a Fisher–Yates shuffle and statistically unbiased selection from a CSPRNG.
- Expanded the excluded similar-character list to: `l I 1 O 0 o 5 S 8 B 2 Z 6 G`.
- Calculated the actual **entropy bits** of the output and displayed them next to the result.
- Improved the **strength evaluator**: detection of common words, repeated, sequential, and date patterns, character-set size estimation for Arabic and Latin scripts, and approximate crack-time estimation.
- **Batch generation** of up to 20 results (1 / 5 / 10 / 20) with copying each result individually and hiding/showing all.

### Security and Privacy

- **Automatic clipboard clearing** after 60 seconds (optional, enabled by default), and it does not clear the clipboard if the user has changed its content. Implemented in the application's main process, with a temporary fallback in the web version.
- Run the application inside a **Sandbox** (`app.enableSandbox()`) with `contextIsolation`, `nodeIntegration: false`, `sandbox: true`, and a strict CSP enabled.
- **Single-instance** lock for the application (`requestSingleInstanceLock`).
- WebContents hardening: blocking external navigation, pop-up windows, and `webview`, rejecting all session permissions, and allowing only `file://`, `devtools://`, and `data:` requests.
- Restricted IPC channels to the trusted sender (`clipboard:write-text`, `settings:load`, `settings:save`) and validated value types and limits.
- **Temporary in-memory history** of the last 5 results (optional) that is not written to disk.
- Disabled updates in the **Legacy** version (Electron 22) and in development mode; update checking is **manual only** from the menu and via `electron-updater`.

### Interface and User Experience

- **Bilingual**: Arabic (RTL) and English (LTR) with instant switching of all interface text, menus, and notifications.
- **Theme**: dark / light / follow system, with the preference saved and applied to the application window (`nativeTheme.themeSource`).
- **Settings persistence** in `userData/settings.json` with atomic and deferred writes, sanitization of invalid values, and saving the window position, size, and state and restoring them at startup if visible on an available display.
- **Keyboard shortcuts**: `Ctrl/Cmd+C` to copy the output when no text is selected, `Ctrl/Cmd+,` to open settings, and `Esc` to close them, in addition to the localized application menu items.
- Accessibility improvements: ARIA labels, appropriate roles, `prefers-reduced-motion` support, and good keyboard navigation.
- Complete localized application menu (File, Edit, View, Window, Help) with "About" and "Check for Updates".

### Platforms and Build

- **Windows 10/11**: multilingual NSIS installer (Arabic and English) + portable version, trimming Electron language packs to `ar` and `en-US`, and `maximum` compression.
- Optional Windows signing configuration (`WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` or `CSC_LINK` / `CSC_KEY_PASSWORD`) via `electron-builder`.
- **Windows ARM64** and **Linux ARM64** configurations in `electron-builder.arm64.yml` and `electron-builder.linux-arm64.yml` (built via GitHub Actions).
- **macOS**: removed `identity: null`, enabled `hardenedRuntime` and `gatekeeperAssess: false`, added `LSMinimumSystemVersion: 11.0` and copyright information, and support for automatic signing and notarization when Apple secrets are provided.
- **Linux**: icons in sizes 16–512, English `.desktop` metadata (name, description, categories, keywords), and a separate **Flatpak** configuration (`electron-builder.flatpak.yml`) with limited permissions (no full access to the user's home directory or network).
- Added `settings-store.js` to the application files and to the Linux build script via WSL.

### Website and Web Version

- **Landing page**: version 1.1.0, fixed download names not tied to the version number, a new **SHA-256** checksums section bound to the `CHECKSUMS:START/END` markers, an expanded features section, and updated FAQs.
- Fixed download names: `2 Password Setup.exe` (and a `2 Password.exe` copy for the `download.html` page), `2-Password-Portable.exe`, `2-Password-Legacy-Setup.exe`, `2-Password-Legacy-Portable.exe`, `2-Password-Linux-x86_64.AppImage`, `2-Password-Linux-amd64.deb`, `2-Password-Linux-x86_64.rpm`, `2-Password-Linux-x64.pkg.tar.xz`, `2-Password-Linux-x64.tar.gz` (plus Flatpak/ARM64/macOS when available from CI).
- New scripts: `make-download-page.mjs` (generating `download.html` while preserving the checksum table), `checksums.mjs`, `assemble-site.mjs` (assembling `_site` and generating `SHA256SUMS.txt` and `downloads.json` and updating the checksum table), and `screenshots.mjs` (the new PWA screenshots 1280×720 and 720×1280 and the interface screenshot).
- **PWA**: added `id`, `display_override`, `screenshots` (wide and narrow), and `shortcuts` (password / passphrase), and updated the Service Worker to `v2` with `core.js`, `i18n.js`, and `wordlist.js`.
- Deployed the site via **GitHub Pages** from the CI workflow (`_site` is assembled from the actual build outputs without committing large binary files to Git).

### Engineering and Tests

- Moved shared logic into `src/core.js`, `src/i18n.js`, and `src/wordlist.js` (testable in Node without a DOM).
- Automated tests: `tests/core.test.mjs`, `tests/settings-store.test.mjs`, `tests/site.test.mjs`, and the desktop integration test `tests/desktop.e2e.mjs` (CDP).
- New GitHub Actions workflow: tests, Windows builds (modern + Legacy, and ARM64), macOS (x64 + arm64), Linux (x64 + arm64 + Flatpak), pinning Actions versions to commit SHAs, build provenance attestations, optional GPG signing, automatic release on tags, and GitHub Pages deployment.
- `dependabot.yml` for weekly npm and GitHub Actions updates, `CHANGELOG.md`, and exact pinning of `electron`, `electron-builder`, and `electron-updater` versions.

### Notes and Known Changes

- The application is not commercially signed by default; actual signing for Windows and macOS requires certificates and an Apple account from the user.
- The `electron-builder.yml` and `package.json` repository values are set to `GoCraft-sketch/2-Password` for publishing and auto-update.
- The Legacy version is based on Electron 22.3.27, which is end-of-life (EOL) and receives no security fixes.

## [1.0.0] — 2026-12-18

- Initial release: an Arabic RTL password generator and strength evaluator as an Electron app for Windows and Linux, a PWA web version, landing and direct download pages, and a Legacy version for Windows 7/8/8.1.
