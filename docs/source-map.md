# 🗺️ Source Code Map — 2 Password 1.2.0

This file explains where each part of the application and website source code lives, and what each file does.

## 📍 Project location

```text
2-Password/
```

This is the repository root (the folder that contains `package.json`). All the following commands are run from
inside it, regardless of where you cloned or extracted the project on your machine.

## 🧩 Application source code (Electron)

### Background process (Main Process)

| File                | Function                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.js`           | Main entry point for the application. Creates the fixed Electron window (760×600), prevents maximizing and resizing, manages the language menu and title, and registers IPC channels with the interface (generate, copy, settings, clear clipboard).                                                                                               |
| `preload.js`        | The secure bridge between the interface and the background process via `contextBridge`, exposing only the allowed functions (`onGenerate`, `onCopy`, `loadSettings`, `saveSettings`, `copyText` …).                                                                                                                                                |
| `settings-store.js` | `SettingsStore` class (plus the compatible `createSettingsStore` factory): reads and atomically writes `settings.json` inside `userData`, sanitizes invalid values (e.g., unknown language -> `ar`), caps the file at 64 KB, drops unknown/prototype-pollution keys, returns defensive copies, and uses owner-only temp-file permissions on POSIX. |

### Interface (Renderer)

| File                      | Function                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/index.html`          | The structure of the interface: the password field, options, strength bar, language menu with globe button, settings, and footer.                                                                                                                                                                                                                                                          |
| `src/styles.css`          | All styles: dark/light/auto theme, RTL/LTR, language menu, flags, font-size responsiveness, and interface animations.                                                                                                                                                                                                                                                                      |
| `src/renderer.js`         | Interface logic: events, batch generation, copying, verified clipboard auto-clear, opening/closing the language menu, keyboard shortcuts, and saving settings.                                                                                                                                                                                                                             |
| `src/core.js`             | The generation core as OOP classes (`SecureRandom`, `CharsetPolicy`, `EntropyCalculator`, `PasswordGenerator`, `PassphraseGenerator`, `StrengthEstimator`) with a compatible functional facade: CSPRNG passwords, Diceware passphrases, entropy calculation, strength evaluation, and similar-character exclusion. `secureRandomIndex` rejects non-integer, negative, and `> 2^32` bounds. |
| `src/clipboard-policy.js` | Shared clipboard-safety policy: reads the clipboard and clears it only when its text exactly matches the copied value; used by the Electron main process, the PWA, and tests.                                                                                                                                                                                                              |
| `src/i18n.js`             | Complete dictionaries for the ten languages (ar, en, zh, de, tr, fr, ar-TN, es, hi, eo), the `normalize` and `isRtl` functions, and text and title translation.                                                                                                                                                                                                                            |
| `src/wordlist.js`         | The complete EFF Diceware list (7776 words) used in passphrases.                                                                                                                                                                                                                                                                                                                           |
| `src/flags/*.svg`         | Flags for the ten languages shown in the globe menu.                                                                                                                                                                                                                                                                                                                                       |

## 🛠️ Build and automation scripts

| File                               | Function                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/make-icon.ps1`            | Generates `assets/icon.ico` (16–128 DIB frames + 256 PNG) and `icon-256/512/1024.png` from the lock logo.                                                                                                                                                                                                                        |
| `scripts/make-installer-brand.ps1` | Generates the installer/uninstaller icons and NSIS images: `installerIcon.ico`, `uninstallerIcon.ico`, `installerHeaderIcon.ico`, `installerHeader.bmp`, `installerSidebar.bmp`, `uninstallerSidebar.bmp`.                                                                                                                       |
| `scripts/make-sbom.mjs`            | `CycloneDxSbomBuilder` class: runs npm's built-in `npm sbom --sbom-format=cyclonedx` through the current Node binary (no shell) and writes a validated CycloneDX JSON SBOM. Discovers npm only at fixed paths next to the running Node installation (ignores `npm_execpath`) and rejects `--out` paths outside the project root. |
| `scripts/sync-web.mjs`             | Copies the application files from `src/` to `website/app/` and generates the PWA web version (`index.html`, `manifest`, `sw.js`, `web.js`).                                                                                                                                                                                      |
| `scripts/make-download-page.mjs`   | Generates `website/download.html` from `website/index.html`, changing the download link to `2 Password.exe`.                                                                                                                                                                                                                     |
| `scripts/checksums.mjs`            | Computes the SHA-256 and sizes of the files in `website/downloads` and writes `SHA256SUMS.txt` and `downloads.json`.                                                                                                                                                                                                             |
| `scripts/assemble-site.mjs`        | Copies the latest build outputs from `dist/` and `dist-linux/` to `website/downloads/`, updates the checksum tables, and refreshes every download size label (buttons, platform cards, FAQ copy, and the `PROFILES` data) in the two pages so they match the assembled files.                                                    |
| `scripts/make-portable-zips.mjs`   | Compresses the Windows `win-modern/win-unpacked` folder into a directly runnable ZIP file (Deflate via built-in zlib).                                                                                                                                                                                                           |
| `scripts/winget-manifests.mjs`     | Generates the three WinGet files (version, installer, locale) from `package.json` and the local installer, supports `--installer-url` and `--out`; callable programmatically.                                                                                                                                                    |
| `scripts/winget-install-local.mjs` | Installs the latest version locally via `winget install --manifest` with a local HTTP server on `127.0.0.1`, a temporary manifest, and SHA-256 verification.                                                                                                                                                                     |
| `scripts/screenshots.mjs`          | Captures the English interface screenshots (desktop and web) used on the website (`website/app-screenshot.png`, PWA screenshots), in `docs/screenshot.png`, and in the `docs/screenshots/` gallery.                                                                                                                              |
| `scripts/build-linux-wsl.sh`       | Builds Linux packages from inside WSL.                                                                                                                                                                                                                                                                                           |

## ✅ Tests

| File                               | Covers                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/core.test.mjs`              | Generation, entropy, strength evaluation, Diceware passphrases.                                                                                                                                                                                                                                                                                    |
| `tests/core-fuzz.test.mjs`         | OOP core classes and facade compatibility, `secureRandomIndex` validation, deterministic property/fuzz tests for shuffle, passwords, passphrases (separator-safe wordlists for hyphenated dictionary words), strength evaluation, and pool estimation.                                                                                             |
| `tests/clipboard-policy.test.mjs`  | Clipboard auto-clear policy: exact-match verification, external replacement, unavailable/denied reads, Desktop/PWA adapters, and no blind clipboard writes.                                                                                                                                                                                        |
| `tests/hardening.test.mjs`         | Electron fuses, hardened `webPreferences`, navigation/popup/webview/DevTools blocking, permissions and local-only requests, IPC sender checks, frozen preload API, CSP/maxlength in desktop and web HTML, packaged-build `--dev` and remote-debugging handling.                                                                                    |
| `tests/workflow-security.test.mjs` | Action SHA pinning + version comments, read-only top-level permissions, concurrency/safe triggers, `persist-credentials: false`, Dependabot config, Dependency Review workflow, pinned Prettier/actionlint/TypeScript configuration and CI steps, strict main/renderer type boundaries, shared IPC channels, and toolchain documentation metadata. |
| `tests/sbom-builder.test.mjs`      | SBOM builder output validation, project-root output containment, and proof that the CLI ignores an attacker-controlled `npm_execpath`.                                                                                                                                                                                                             |
| `tests/i18n.test.mjs`              | The ten languages, native names, RTL/LTR, translation, symbol normalization.                                                                                                                                                                                                                                                                       |
| `tests/settings-store.test.mjs`    | `SettingsStore` class/factory API, sanitization and limits, hostile types, prototype-pollution resistance, defensive copies, 64 KB cap, atomic writes, reading/writing/resetting settings, POSIX permissions.                                                                                                                                      |
| `tests/installer-brand.test.mjs`   | Installer icons, ICO frames (DIB + PNG), NSIS images, generation scripts.                                                                                                                                                                                                                                                                          |
| `tests/legacy-retirement.test.mjs` | Confirms the retired Electron 22 Legacy build is absent from CI, build scripts, portable ZIPs, site assembly, runtime code, translations, landing pages, download metadata, and support docs.                                                                                                                                                      |
| `tests/workflow-layout.test.mjs`   | Confirms the split workflows only contain jobs that run for their trigger (PR CI calls the reusable core workflow, `main` publishes Pages, `v*` tags create releases, macOS is manual) and have no job-level `if` conditions that would show gray skipped checks.                                                                                  |
| `tests/site.test.mjs`              | Website pages, checksums, deploy-time size refresh, download links, and the presence of all assets.                                                                                                                                                                                                                                                |
| `tests/desktop.e2e.mjs`            | Comprehensive test of the real application via Electron: languages, theme, copying and verified auto-clear (including graceful quit), window stability, saving settings.                                                                                                                                                                           |

## ⚙️ Build configuration

| File                                      | Function                                                                                                                                                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `package.json`                            | Application name, version 1.2.0, Node/npm engines, `packageManager`, commands (`start`, `lint`, `typecheck`, `format`, `format:check`, `test`, `sbom`, `dist:*`), and dependencies (including exact `typescript` 7.1.2).       |
| `package-lock.json`                       | Exact pinning of dependency versions.                                                                                                                                                                                          |
| `.nvmrc`                                  | Pins Node.js 26 for local development.                                                                                                                                                                                         |
| `eslint.config.mjs`                       | ESLint 10 flat config covering the Electron main/preload files, shared/browser scripts, website scripts, and Node scripts/tests.                                                                                               |
| `.prettierrc.json`                        | Prettier 3.10.3 configuration: print width 140 (200 for `src/i18n.js`), 4-space JS/MD (2-space JSON/YAML), no trailing commas, LF.                                                                                             |
| `.prettierignore`                         | Excludes generated/synced files, npm-owned lockfile, data wordlist, build outputs, and static HTML/CSS from Prettier.                                                                                                          |
| `tsconfig.base.json` / `tsconfig.json`    | Shared TypeScript 7.1.2 strict check-mode options and the solution entry referencing the two process scopes.                                                                                                                   |
| `tsconfig.main.json`                      | Electron main/preload/settings scope: `NodeNext`, Node.js types, no DOM library, shared/main declarations.                                                                                                                     |
| `tsconfig.renderer.json`                  | Renderer/PWA scope: `preserve` modules, DOM types, no Node.js types, shared/renderer declarations.                                                                                                                             |
| `types/shared/`                           | Shared IPC contract (`ipc.d.ts`), persisted settings model (`settings.d.ts`), and core/clipboard result types (`core.d.ts`).                                                                                                   |
| `types/main/` / `types/renderer/`         | Boundary globals for each scope: DOM-free main declarations and renderer `Window` bridge/shared module declarations.                                                                                                           |
| `electron-builder.yml`                    | Modern build configuration: Windows x64, NSIS, Portable, Linux, icons, installer branding, publishing, and `electronFuses` hardening.                                                                                          |
| `electron-builder.legacy.yml`             | Historical reference only: retired Windows 7/8/8.1 Electron 22.3.27 build (not used for new releases).                                                                                                                         |
| `electron-builder.arm64.yml`              | Windows ARM64 build.                                                                                                                                                                                                           |
| `electron-builder.linux-arm64.yml`        | Linux ARM64 build.                                                                                                                                                                                                             |
| `electron-builder.flatpak.yml`            | Flatpak build.                                                                                                                                                                                                                 |
| `.github/workflows/core.yml`              | Reusable workflow with the `test`, `windows`, and `linux` jobs called by the PR, main, and release workflows; `test` runs Prettier, ESLint 10, TypeScript 7.1.2 (`npm run typecheck`), and SHA-256-verified actionlint 1.7.12. |
| `.github/workflows/ci.yml`                | Pull-request checks only: calls the reusable core workflow (no conditionally skipped jobs).                                                                                                                                    |
| `.github/workflows/build.yml`             | Pushes to `main` and manual dispatch from `main`: core checks + Windows ARM64 + Linux ARM64 + Flatpak + site assembly + GitHub Pages.                                                                                          |
| `.github/workflows/release.yml`           | `v*` tag pushes: core checks + Windows ARM64 + Linux ARM64 + Flatpak + checksums + GitHub Release.                                                                                                                             |
| `.github/workflows/macos.yml`             | Manual `workflow_dispatch` macOS DMG/ZIP build with optional signing/notarization and attestation.                                                                                                                             |
| `.github/workflows/codeql.yml`            | CodeQL analysis for GitHub Actions and JavaScript/TypeScript.                                                                                                                                                                  |
| `.github/workflows/dependency-review.yml` | Pull-request-only Dependency Review at high severity with read-only permissions.                                                                                                                                               |
| `.github/dependabot.yml`                  | Weekly grouped npm (minor/patch) and GitHub Actions update PRs.                                                                                                                                                                |
| `.gitignore`                              | Excludes `node_modules`, build outputs, generated `sbom.cdx.json`, and temporary files.                                                                                                                                        |

## 🌐 Official website

| Path                                             | Function                                                                                                             |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `website/index.html`                             | The complete landing page (English LTR) — downloads `2 Password Setup.exe`.                                          |
| `website/download.html`                          | A complete copy of the page — downloads `2 Password.exe`.                                                            |
| `website/app/`                                   | The installable web version (PWA) with Service Worker and icons.                                                     |
| `website/downloads/`                             | Final download files, including the compressed file `2-Password-Portable.zip` + `SHA256SUMS.txt` + `downloads.json`. |
| `website/icon.png`, `website/app-screenshot.png` | Website icon and application screenshot.                                                                             |
| `website/README.md`                              | Explains deploying the website and updating checksums.                                                               |

## 🎨 Assets

| Path                                                                           | Function                                                                                                                                                        |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assets/icon.ico`                                                              | Application/installer icon (DIB 16–128 + PNG 256).                                                                                                              |
| `assets/icon-256.png`, `icon-512.png`, `icon-1024.png`, `icon.png`             | PNG icons for the website, PWA, and documentation.                                                                                                              |
| `assets/installerIcon.ico`, `uninstallerIcon.ico`, `installerHeaderIcon.ico`   | NSIS icons.                                                                                                                                                     |
| `assets/installerHeader.bmp`, `installerSidebar.bmp`, `uninstallerSidebar.bmp` | Installer and uninstaller wizard images.                                                                                                                        |
| `docs/banner.png`                                                              | README hero banner (1600×500, English).                                                                                                                         |
| `docs/architecture.svg` / `docs/architecture.png`                              | Editable architecture diagram source and its rendered PNG used in the README.                                                                                   |
| `docs/screenshot.png`                                                          | English application screenshot (760×600).                                                                                                                       |
| `docs/screenshots/`                                                            | Documentation gallery: `passphrase-mode.png`, `language-menu.png`, `settings-dark.png`, `website-landing.png`, `website-features.png`, `website-checksums.png`. |
| `docs/linux-apparmor.md`                                                       | AppArmor notes on Ubuntu 24.04.                                                                                                                                 |
| `LICENSE`                                                                      | MIT license.                                                                                                                                                    |
| `SECURITY.md`                                                                  | Security policy: supported versions, private vulnerability reporting, scope, and security model summary.                                                        |
| `README.md`                                                                    | Complete project guide (running, building, publishing, troubleshooting).                                                                                        |
| `CHANGELOG.md`                                                                 | Changelog for each version.                                                                                                                                     |

## ▶️ Running the project from source

Requires Node.js 24 or newer and npm 11 or newer; CI and `.nvmrc` use Node.js 26 and `packageManager` pins npm 11.21.3.

```bash
cd 2-Password   # the repository root that contains package.json
npm ci
npm start            # run the application
npm run lint         # ESLint 10 (flat config)
npm run typecheck    # TypeScript 7.1.2 strict checks (Electron main + renderer scopes)
npm run format       # Prettier write mode
npm run format:check # Prettier check mode (used in CI)
npm test             # unit, security, fuzz, and site tests
npm run test:e2e     # comprehensive Electron test
npm run sbom         # generate sbom.cdx.json (CycloneDX)
# actionlint 1.7.12 (installed separately): actionlint -oneline -shellcheck=
```

### TypeScript foundation (TypeScript 7.1.2)

Runtime files remain JavaScript so Electron and the PWA load exactly the same code; `npm run typecheck` runs `tsc -p tsconfig.main.json` and `tsc -p tsconfig.renderer.json` in strict check mode (`strict`, `noImplicitAny`, `strictNullChecks`, `allowJs`, `checkJs`, `noEmit`).

- `tsconfig.base.json` holds the shared strict options; `tsconfig.json` is the editor/solution entry that references both scopes.
- `tsconfig.main.json` covers `main.js`, `preload.js`, `settings-store.js`, the shared Node-safe modules (`src/i18n.js`, `src/clipboard-policy.js`), `types/shared/`, and `types/main/` with `module: NodeNext` and Node.js types but no DOM library.
- `tsconfig.renderer.json` covers `src/core.js`, `src/clipboard-policy.js`, `src/i18n.js`, `src/renderer.js`, `types/shared/`, and `types/renderer/` with DOM types but no Node.js types.
- `types/shared/ipc.d.ts` defines the IPC channels, invoke/event payloads, and `PasswordGeneratorBridge`; `types/shared/settings.d.ts` defines the persisted settings model; `types/shared/core.d.ts` defines the generation, strength, and clipboard-policy result contracts. `types/main/globals.d.ts` and `types/renderer/globals.d.ts` declare each process boundary (`window.passwordGenerator`, `PasswordCore`, `PasswordI18N`, `ClipboardPolicy`).
- `tests/workflow-security.test.mjs` guards the strict flags, scope separation, shared IPC channels, CI step, and this documentation. CI runs `npm run typecheck` inside the existing reusable `test` job.

### Building installers

```bash
npm run dist:win          # modern Windows 10/11
npm run dist:portable     # portable version
npm run dist:linux        # Linux
npm run assemble:site     # update website files and checksums
```

## 📦 What does the source archive contain?

The archive `2-Password-Source-1.2.0.zip` contains everything above **except**:

- `node_modules/` — can be restored with `npm ci`.
- `dist/`, `dist-linux/` — ready build outputs (installers).
- `website/downloads/*.exe|*.deb|*.rpm|*.AppImage|*.tar.gz|*.pkg.tar.xz` — large download files.
- Temporary files or logs.

In other words, the archive contains the complete source code + build configuration + tests + website + assets, and any developer can fully rebuild the application from it via `npm ci` and then the build commands above.
