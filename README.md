# 🔐 2 Password — Password Generator & Strength Evaluator (Desktop + Web PWA)

![2 Password — Password & Passphrase Generator banner](docs/banner.png)

[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-1.2.0-2563eb.svg)](CHANGELOG.md)
[![Electron](https://img.shields.io/badge/Electron-45.8.2-47848F?logo=electron&logoColor=white)](package.json)
[![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20Linux%20%7C%20macOS%20%7C%20Chrome%20OS-0a1b3a.svg)](#-platforms-and-build-status)
[![Tests](https://img.shields.io/badge/tests-node%3Atest%20%2B%20desktop%20E2E-16a34a.svg)](#-tests)

**2 Password** is a multilingual password generator and strength checker with a ten-language interface (including Arabic RTL) for generating passwords and passphrases
and evaluating their strength, running **fully locally without an internet connection**. Built with **Electron 45.8.2**
alongside an installable web version (**PWA**), a complete English landing page, and a direct download page with the same design.

**Current version: 1.2.0**

![Application screenshot (English UI)](docs/screenshot.png)

---

## ✨ What's New in 1.2.0

- **10 complete languages** in the app, desktop, and web version: Arabic (RTL), English, Chinese, German, Turkish, French, Tunisian (RTL), Spanish, Hindi, Esperanto.
- **A globe-button language dropdown menu** showing each language's flag and native name in its own script, with a ✓ mark on the current language; it is applied immediately to all text, menus, notifications, and page direction (RTL/LTR).
- **Full keyboard support** in the menu: arrow keys, Home/End, Enter/Space, Esc, and Tab, plus closing by clicking outside it, with the language choice saved in `settings.json` (and in `localStorage` for the web version).
- **Tunisian** (`ar-TN`) with an independent translation from Modern Standard Arabic and RTL direction, **Esperanto** (`eo`) with its own flag, and **Hindi** (`hi`) in Devanagari script.
- **Installer and Chromium resources update**: Chromium language packs for the eight available languages, and built-in NSIS installer languages (Arabic, English, Chinese, German, French, Spanish, and Turkish).
- **Service Worker v3** caches the ten flags within the app shell for offline operation.

---

## ✨ Core Features (1.1.0)

- **Diceware passphrases** from the full EFF list (7,776 words, 3–10 words, space/hyphen/dot separators).
- **Entropy in bits** for the output + **enhanced strength evaluator** (common words, repeated/sequential/date patterns, estimated crack time).
- **Batch generation** (1 / 5 / 10 / 20) with copying any result and hiding/showing results.
- **Guarantee of one character from each enabled character set** + Fisher–Yates shuffle + unbiased selection from a CSPRNG.
- **Broader exclusion of similar characters**: `l I 1 O 0 o 5 S 8 B 2 Z 6 G`.
- **Automatic clipboard clearing** after 60 seconds (optional, enabled by default) only after verifying the clipboard still holds the copied item, so content you copy later from another app is left untouched.
- **10 languages** (Arabic, English, Chinese, German, Turkish, French, Tunisian, Spanish, Hindi, Esperanto) with instant switching from the globe menu, and a **dark/light/automatic theme** following the system.
- **Saving settings** and the window position and size locally (`settings.json`) and restoring them safely.
- **Temporary in-memory history** of the last 5 results (optional, never written to disk).
- **Shortcuts**: `Ctrl/Cmd+C` to copy the output, `Ctrl/Cmd+,` to open settings, `Esc` to close them.
- **Security hardening**: sandboxed execution, single-instance lock, strict CSP, IPC restricted to the trusted sender, rejection of session/device permissions and external navigation, hardened `webPreferences`, production DevTools shortcut blocking, and Electron fuses (no `runAsNode`/`NODE_OPTIONS`/`--inspect`, encrypted cookies, ASAR-only loading with embedded integrity validation).
- **Multilingual Windows installer** (7 built-in languages), trimming Chromium language packs to the supported ones (`ar`, `en-US`, `zh-CN`, `de`, `tr`, `fr`, `es`, `hi`), and `maximum` compression.
- **Linux**: icons 16–512, English `.desktop` metadata, optional Flatpak bundle, and ARM64 builds.
- **CI/CD**: ESLint, unit/security/fuzz tests, full `npm audit`, CycloneDX SBOM, pull-request Dependency Review, Dependabot, builds for all platforms (including macOS, ARM64, and Flatpak), optional GPG signing,
  build provenance attestations, GitHub Pages deployment, and automatic release on tags, with Actions pinned to commit SHAs.

The full changelog is in [`CHANGELOG.md`](CHANGELOG.md).

---

## 📸 Screenshots

All screenshots show the English interface.

| Password generation                         | Diceware passphrase mode                                          |
| ------------------------------------------- | ----------------------------------------------------------------- |
| ![Password generation](docs/screenshot.png) | ![Diceware passphrase mode](docs/screenshots/passphrase-mode.png) |

| Globe language menu (10 languages)                         | Dark theme and settings                                        |
| ---------------------------------------------------------- | -------------------------------------------------------------- |
| ![Globe language menu](docs/screenshots/language-menu.png) | ![Dark theme and settings](docs/screenshots/settings-dark.png) |

| English landing page                                          | Feature overview                                                        |
| ------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ![English landing page](docs/screenshots/website-landing.png) | ![Landing page features section](docs/screenshots/website-features.png) |

| SHA-256 checksum table                                            | Mobile PWA layout                                                                     |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| ![SHA-256 checksum table](docs/screenshots/website-checksums.png) | <img src="website/app/screenshot-mobile.png" alt="Mobile PWA screenshot" width="230"> |

> Regenerate the website screenshots, `docs/screenshot.png`, and the complete `docs/screenshots/` gallery with `npm run screenshots`.

---

## 🏗️ Architecture

![2 Password 1.2.0 architecture overview](docs/architecture.png)

- **Desktop app** (`main.ts`, `preload.ts`, `settings-store.ts`, `application/*.ts`, `electron/*.ts`, `src/*.ts`): every source file is TypeScript and `npm run build` compiles it to runnable `.js` beside the source (the emitted `.js` files are gitignored). `main.ts` is the composition root for a fixed 760×600 window, sandboxed renderer, strict Content Security Policy, a narrow validated IPC surface, and fully offline operation. The Electron adapters live in `electron/` (`WindowManager`, `MenuBuilder`, `IpcController`) and delegate settings, localization, clipboard safety, and updates to the application services in `application/` (`SettingsRepository`, `I18nService`, `ClipboardService`, `UpdateService`).
- **Shared core and policy** (`src/core.ts`, `src/core/*.ts`, `src/clipboard-policy.ts`, `src/i18n.ts`, `src/wordlist.ts`, `src/renderer.ts`, `src/web.ts`, `src/sw.ts`): `src/core.ts` keeps the public `PasswordCore` facade while each focused class (`PasswordGenerator`, `PassphraseGenerator`, `StrengthEstimator`, `EntropyCalculator`, secure random, charset policy, constants) lives in its own UMD-compatible TypeScript module under `src/core/`. The same generation, evaluation, clipboard-safety policy, and localization layer is used directly by the desktop renderer; `scripts/sync-web.mts` copies the compiled JavaScript into `website/app/` for the PWA (parity is enforced by `tests/site.test.mts`).
- **Website and PWA** (`website/`): self-contained English landing page, generated direct-download page, SHA-256 integrity tables, an installable offline PWA with Service Worker v5 (`twopassword-web-v5`, caching the seven `website/app/core/*.js` modules before `core.js`), and fixed-name downloadable builds.
- **Build layer** (`build/*.mts` + thin `scripts/*.mts` CLI wrappers, compiled to `.mjs`): `SiteAssembler`, `ChecksumService`, `PortableZipBuilder`, and `WinGetManifestBuilder` encapsulate site assembly, checksums, portable ZIP creation, and WinGet manifest generation while preserving the existing script exports.
- **Automation** (`.github/workflows/` + npm scripts): unit/site/desktop tests, multi-platform electron-builder targets, site assembly, checksum generation, WinGet manifest validation, GitHub Pages deployment, and tagged GitHub Releases.

The editable diagram source is [`docs/architecture.svg`](docs/architecture.svg).

---

## 🌍 Platforms and Build Status

| Platform                                    | Version                                                  | Status                                             | Notes                                                                                                                     |
| ------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Windows 10 / 11** (x64)                   | Electron 45.8.2 — Setup + Portable                       | ✅ Built and tested locally                        | Multilingual NSIS installer + portable version. Unsigned by default → SmartScreen: **More info → Run anyway**.            |
| **Linux** (x64)                             | Electron 45.8.2 — AppImage / DEB / RPM / pacman / tar.gz | ✅ Built and tested locally (via WSL)              | See the AppArmor section below for running the AppImage on Ubuntu 24.04+.                                                 |
| **macOS** (Intel x64 + Apple Silicon arm64) | Electron 45.8.2 — DMG + ZIP                              | ⚙️ Built via GitHub Actions (requires a Mac or CI) | The web version (PWA) works immediately on macOS. Signing and notarization are automatic when Apple secrets are provided. |
| **Chrome OS / ChromeOS Flex**               | Web PWA + Linux packages via Crostini                    | ✅ Via the browser                                 | Install the PWA from Chrome, or use the `.deb`/AppImage inside Crostini.                                                  |
| **Windows ARM64**                           | `electron-builder.arm64.yml`                             | ⚙️ CI only (`windows-11-arm`, public repository)   | Automatically added to downloads when built.                                                                              |
| **Linux ARM64**                             | `electron-builder.linux-arm64.yml`                       | ⚙️ CI only (`ubuntu-24.04-arm`, public repository) | AppImage / DEB / RPM / tar.gz.                                                                                            |
| **Linux Flatpak** (x86_64)                  | `electron-builder.flatpak.yml`                           | ⚙️ CI only (`flatpak-builder`)                     | Limited permissions: no full access to the user's home directory and no network.                                          |

> **Retired platform:** Windows 7 / 8 / 8.1 is no longer supported. That older build relied on an end-of-life
> runtime that receives no security fixes, so it is retired from CI, build scripts, and new-release downloads.
> Historical `v1.2.0` release assets remain unchanged; upgrade to Windows 10/11 or use the web app.

> **Explicit note:** macOS, ARM64, and Flatpak builds cannot be produced on a Windows machine; their configurations
> and CI workflows are ready, but their outputs are generated when Actions run in a real GitHub repository. Commercial
> signing for Windows and macOS requires certificates/a developer account from the user, and auto-update requires
> setting the real `owner`/`repo` in `electron-builder.yml`.

---

## 📦 Downloads and Integrity Verification

All downloadable files are collected in `website/downloads/` under **fixed names not tied to the version number**
(generated by `scripts/assemble-site.mts`, compiled to `scripts/assemble-site.mjs`, from the actual build outputs):

| File                                                                        | Platform / Format                                                                                  |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `2 Password Setup.exe`                                                      | Windows 10/11 — Setup (EXE)                                                                        |
| `2 Password.exe`                                                            | An exact copy of Setup downloaded from `website/download.html`                                     |
| `2-Password-Portable.exe`                                                   | Windows 10/11 — Portable                                                                           |
| `2-Password-Portable.zip`                                                   | Windows 10/11 — Compressed ZIP archive: extract it, then run `2 Password.exe` without installation |
| `2-Password-Linux-x86_64.AppImage`                                          | Linux — AppImage                                                                                   |
| `2-Password-Linux-amd64.deb`                                                | Ubuntu / Debian                                                                                    |
| `2-Password-Linux-x86_64.rpm`                                               | Fedora / openSUSE                                                                                  |
| `2-Password-Linux-x64.pkg.tar.xz`                                           | Arch Linux (pacman)                                                                                |
| `2-Password-Linux-x64.tar.gz`                                               | Generic Linux archive                                                                              |
| `2-Password-Linux-x86_64.flatpak`                                           | Flatpak (from CI)                                                                                  |
| `2-Password-Setup-arm64.exe` / `2-Password-Portable-arm64.exe`              | Windows ARM64 (from CI)                                                                            |
| `2-Password-Linux-arm64.AppImage` / `.deb` / `aarch64.rpm` / `arm64.tar.gz` | Linux ARM64 (from CI)                                                                              |
| `2-Password-mac-x64.dmg` / `2-Password-mac-arm64.dmg` (+ `.zip`)            | macOS (from CI)                                                                                    |

- **`SHA256SUMS.txt`**, **`downloads.json`**, and **`SHA256SUMS.txt.asc`** (GPG when enabled in CI): generated automatically
  via `scripts/checksums.ts`, and the checksum table is displayed in the "Integrity Verification" section of `website/index.html`
  and `website/download.html`.
- To verify locally:

    ```powershell
    # Windows
    certutil -hashfile "2 Password Setup.exe" SHA256

    # Verify all files at once (PowerShell)
    Get-Content SHA256SUMS.txt | ForEach-Object {
        $hash, $name = $_ -split '  ', 2
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath $name).Hash -ne $hash) { Write-Host "MISMATCH: $name" }
    }
    ```

    ```bash
    # Linux / macOS
    sha256sum -c SHA256SUMS.txt
    # When a GPG signature is present:
    gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt
    ```

> The download binaries are large (> 100 MB) and excluded from Git via `.gitignore`; they are built and collected in CI
> or locally via `npm run assemble:site`. The `SHA256SUMS.txt` and `downloads.json` files are kept in the repository.
>
> The files served by GitHub Pages are rebuilt from `main` on every deploy, so their checksums and sizes are regenerated
> for that build and may differ from the assets attached to the tagged `v1.2.0` GitHub Release. Each build publishes its
> own `SHA256SUMS.txt` and `downloads.json`; always compare a download with the checksum file published alongside it.

---

## 🛠️ Running from Source

Requirements: Node.js 24+ and npm 11+; CI and `.nvmrc` use Node.js 26 (`packageManager` pins npm 11.21.3).

```bash
npm ci               # Installs dependencies and runs the build via "prepare"
npm run build        # Compile all TypeScript scopes to runnable .js/.mjs files
npm start            # Run the application (prestart also runs the build)
npm run dev          # Run with developer tools (unpackaged builds only)
npm run lint         # ESLint 10 across TypeScript sources, scripts, and tests
npm run typecheck    # TypeScript 7.1.2 strict checks for main, renderer, build, and test scopes
npm run format       # Format TS/MTS/JSON/YAML/Markdown with Prettier
npm run format:check # Verify formatting without writing files (used in CI)
npm test             # Compiles, then runs unit/security/fuzz/site tests (node:test)
npm run test:e2e     # Desktop integration test via CDP (requires a graphical interface)
npm run sbom         # Write a CycloneDX SBOM to sbom.cdx.json
```

### Code Quality and Formatting

- **ESLint 10 (flat config)**: `eslint.config.mjs` uses the ESLint 10 flat-config format, `@eslint/js` recommended rules, and `@babel/eslint-parser` with its TypeScript parser plugin so `.ts` and `.mts` sources are linted directly. The scopes cover Electron main/application/electron TypeScript files, browser/PWA TypeScript files (`src/`), and Node TypeScript files (`scripts/`, `build/`, `tests/`), plus the config itself. Because core ESLint does not understand type-only references, TypeScript files delegate `no-undef` and unused locals/imports to the compiler (`strict` and `noUnusedLocals` in `tsconfig.base.json`); `no-console` is allowed for CLI scripts, and `no-regex-spaces` is disabled because workflow/SBOM tests intentionally assert literal YAML indentation. Run `npm run lint` locally; CI runs the same command before tests.
- **Prettier 3.10.3**: `.prettierrc.json` sets `printWidth: 140`, `tabWidth: 4`, `trailingComma: "none"`, LF line endings, and preserved prose wrapping; JSON/YAML/Webmanifest files use two-space indentation, and `src/i18n.ts` uses `printWidth: 200` so long translations are not reflowed. `.prettierignore` excludes dependencies/build outputs, npm-owned `package-lock.json`, generated or synced files (`website/app/`, `website/download.html`, `website/downloads/`, `winget-manifests/`), the EFF data file `src/wordlist.ts`, and static HTML/CSS. Use `npm run format` to write changes and `npm run format:check` to verify; after building shared files in `src/`, run `npm run sync:web` to regenerate the tracked `website/app/` JavaScript.
- **actionlint 1.7.12**: CI downloads the official `actionlint_1.7.12_linux_amd64.tar.gz` release archive, verifies its pinned SHA-256 checksum, and runs `actionlint -oneline -shellcheck=` over `.github/workflows/*.yml`. Local contributors can install actionlint 1.7.12 (for example `go install github.com/rhysd/actionlint/cmd/actionlint@v1.7.12` or a release binary) and run the same command.
- **js-yaml 5.6.1**: pinned exactly for the workflow/manifest YAML tests; version 5 ships its own TypeScript declarations, so no local ambient declaration is needed. Every other direct dev/runtime dependency (`typescript` 7.1.2, `electron` 45.8.2, `electron-builder` 26.18.0, `eslint` 10.17.0, `@eslint/js` 10.0.1, `prettier` 3.10.3, `globals` 17.15.1, `@babel/core` 8.1.9, `@babel/eslint-parser` 8.1.8, `electron-updater` 6.8.11) is at its latest dist-tag.
- **TypeScript 7.1.2 (full migration)**: the entire project is authored in TypeScript — Electron main/preload/settings, `application/`, `electron/`, shared core/renderer/PWA scripts, `build/`, `scripts/`, and `tests/`. `npm run build` runs `tsc -p` for the four project configs with `strict`, `noImplicitAny`, `strictNullChecks`, `noUnusedLocals`, and `noEmitOnError`, emitting runnable `.js`/`.mjs` files beside the sources; generated output is gitignored and excluded from Prettier/ESLint. `tsconfig.main.json` covers the Electron main scope (`main.ts`, `preload.ts`, `settings-store.ts`, `application/`, `electron/`; Node.js types, no DOM library, `NodeNext`), `tsconfig.renderer.json` covers the renderer/PWA scope (`src/core.ts`, `src/core/*.ts`, shared browser scripts, `renderer.ts`, `web.ts`, `sw.ts`, `wordlist.ts`; DOM types, no Node.js types, `preserve` modules), `tsconfig.build.json` covers `build/**/*.mts` and `scripts/**/*.mts` (`NodeNext`, Node.js types), and `tsconfig.test.json` covers `tests/**/*.mts`. Shared IPC, settings, core, and core-module contracts live in `types/shared/`, with separate `types/main/` and `types/renderer/` boundary declarations. `npm run typecheck` runs all four configs with `--noEmit`. Electron and the PWA consume the compiled JavaScript; `website/app/` keeps tracked, synced copies of the compiled PWA scripts. `.gitattributes` marks the generated `website/app/**` output as `linguist-generated=true linguist-detectable=false`, so GitHub's language statistics reflect the TypeScript sources rather than the synced PWA runtime.

### Build and Release Commands

| Command                                               | Function                                                                                                                                     |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`                                       | Compile all TypeScript scopes (`main`, `renderer`, `build`, `test`) to runnable `.js`/`.mjs` output                                          |
| `npm run lint`                                        | Run ESLint 10 using the flat config in `eslint.config.mjs`                                                                                   |
| `npm run typecheck`                                   | Run the strict TypeScript 7.1.2 check for the main, renderer, build, and test configurations                                                 |
| `npm run format`                                      | Format supported TypeScript, JSON, YAML, and Markdown files with Prettier                                                                    |
| `npm run format:check`                                | Check formatting with Prettier without writing files                                                                                         |
| `npm run sbom`                                        | Generate a CycloneDX JSON SBOM (`sbom.cdx.json`, gitignored) from the installed dependency tree                                              |
| `npm run dist:win`                                    | Build modern Windows (NSIS + Portable) into `dist/`                                                                                          |
| `npm run zip:win`                                     | Create the ZIP file `2-Password-1.2.0-win-x64.zip` from the `dist/win-modern/win-unpacked` folder                                            |
| `npm run dist:mac`                                    | Build macOS (dmg + zip, x64 + arm64) — on a Mac                                                                                              |
| `npm run dist:linux`                                  | Build the five Linux packages (AppImage, deb, rpm, pacman, tar.gz) — on Linux/WSL                                                            |
| `npm run dist:linux:flatpak`                          | Build Flatpak (requires `flatpak-builder` and runtimes)                                                                                      |
| `npm run dist:linux:arm64` / `npm run dist:win:arm64` | Build ARM64 (on ARM hardware or CI)                                                                                                          |
| `npm run sync:web`                                    | Compile, then sync the shared compiled `src/` JavaScript to `website/app/` and generate `website/app/index.html`                             |
| `npm run make:download`                               | Generate `website/download.html` from `website/index.html`                                                                                   |
| `npm run checksums`                                   | Generate `SHA256SUMS.txt` and `downloads.json` for the downloads folder                                                                      |
| `npm run assemble:site`                               | Assemble `website/` (or `--out _site`) from `dist/` outputs and update the checksum table                                                    |
| `npm run winget:manifests`                            | Generate the three WinGet manifests (`--owner <user> --repo <repo>`) in `winget-manifests/`                                                  |
| `npm run winget:install`                              | Install the latest version locally via WinGet: temporary manifest + local HTTP server + SHA-256 verification                                 |
| `npm run screenshots`                                 | Update the PWA screenshots, the website interface image, `docs/screenshot.png`, and the `docs/screenshots/` gallery via headless Chrome/Edge |

Example of a full local build on Windows:

```powershell
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npx electron-builder --win --publish never --config.directories.output=dist/win-modern
npm run zip:win
```

Inside WSL (Kali/Ubuntu) to build Linux packages and copy them to `dist-linux/`:

```bash
bash scripts/build-linux-wsl.sh
# Or: bash scripts/build-linux-wsl.sh --config electron-builder.flatpak.yml flatpak
```

> Each build uses a separate output folder (`dist/win-modern`, `dist/linux-x64`, ...)
> because electron-builder cleans the output folder before building.

### Application Branding in the Windows Installer

The NSIS installer uses the application's own logo in all installation locations instead of the default NSIS icons:

| Asset                                                           | Usage                                                                 |
| --------------------------------------------------------------- | --------------------------------------------------------------------- |
| `assets/installerIcon.ico`                                      | Installer file icon (same as `assets/icon.ico` at all sizes 16–256)   |
| `assets/uninstallerIcon.ico`                                    | Uninstaller icon and the application icon in "Installed apps"         |
| `assets/installerHeaderIcon.ico`                                | Header/bar icon in quick install modes                                |
| `assets/installerSidebar.bmp` / `assets/uninstallerSidebar.bmp` | Sidebar wizard strip (164×314) on the finish page and uninstall pages |
| `assets/installerHeader.bmp`                                    | Page header (150×57) displaying the logo and the name 2 Password      |

All of these files are referenced explicitly in the `nsis` section of `electron-builder.yml`, and are regenerated from the current logo via:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/make-icon.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/make-installer-brand.ps1
```

> **Browser download icon:** `assets/icon.ico` contains **uncompressed 32bpp DIB** frames for sizes
> 16–128 and a PNG frame for size 256. This is required because Chromium-based browsers (Chrome, Brave, and Edge) extract the icon of
> an exe file only from DIB frames; when all frames were saved as PNG, they showed the generic exe file icon
> (the blue window) in the download history and download bubble even after the download completed. After this change, the
> 2 Password logo (the padlock) appears in the download history and download bubble as soon as the download completes. During an active download, the
> browser keeps the generic icon because the file is not yet complete, then replaces it with the application logo once it completes.
>
> The installer files are unsigned by default; the embedded icon appears in Explorer, the title bar, inside the
> installer pages, and in the browser download history after the download completes, but SmartScreen warnings ("Windows protected your PC")
> remain until a code-signing certificate is provided.

---

## 💻 Installation by Platform

### Windows 10 / 11

1. Download `2 Password Setup.exe` (or `2 Password.exe` from the direct download page) or `2-Password-Portable.exe`, or download the compressed `2-Password-Portable.zip` file, extract it, and run `2 Password.exe` without installation.
2. Unsigned by default: on SmartScreen, click **More info** then **Run anyway**.
3. To uninstall: open **Settings → Apps**, select **2 Password** (under **Installed apps** on Windows 11 or **Apps & features** on Windows 10), and choose **Uninstall**; on Windows 7/8/8.1 use **Control Panel → Programs and Features → 2 Password → Uninstall**. Portable builds are removed by closing the app and deleting the portable EXE or the extracted ZIP folder. The local `settings.json` is kept by default so reinstalling keeps your preferences; delete the app data folder to remove it too.

#### WinGet

- **Install the latest version locally via WinGet** (1.2.0 from the installer in `website/downloads/`):
    ```powershell
    npm run winget:install
    ```
    The `scripts/winget-install-local.ts` script (compiled to `scripts/winget-install-local.mjs` by `npm run build`) generates a temporary WinGet manifest, serves `2 Password Setup.exe` over a local HTTP server on `127.0.0.1`, then runs `winget install --manifest` with SHA-256 checksum verification. Local manifests must be enabled once with administrator privileges:
    ```powershell
    winget settings --enable LocalManifestFiles
    ```
- **Public publishing to WinGet** (`winget install --id Abdo.TwoPassword -e --source winget`):
    1. Upload `2-Password-Setup-1.2.0.exe` to GitHub Releases with the tag `v1.2.0` in your public repository.
    2. Regenerate the manifests with your repository's real owner/repo:
        ```powershell
        npm run winget:manifests -- --owner <username> --repo <repository-name>
        winget validate --manifest winget-manifests\manifests\a\Abdo\TwoPassword\1.2.0
        ```
    3. Copy the folder `winget-manifests/manifests/a/Abdo/TwoPassword/1.2.0` into a fork of the `microsoft/winget-pkgs` repository at the path `manifests/a/Abdo/TwoPassword/1.2.0`, then open a Pull Request (or use `wingetcreate submit`).
    > The manifests in `winget-manifests/` point to `GoCraft-sketch/2-Password`; keep the owner/repository values in sync if the project is forked or renamed.

### Windows 7 / 8 / 8.1 (retired)

- **Not supported.** The older Windows 7 / 8 / 8.1 build is retired from CI, package scripts, portable ZIP
  packaging, site assembly, and new-release downloads because its end-of-life runtime receives no security fixes.
- Historical `v1.2.0` release assets are preserved unchanged but receive no security updates. Upgrade to Windows 10/11
  to use the desktop app, or use the web app (PWA) in a supported browser.

### Linux

```bash
chmod +x 2-Password-Linux-x86_64.AppImage
./2-Password-Linux-x86_64.AppImage

sudo apt install ./2-Password-Linux-amd64.deb          # Ubuntu / Debian
sudo dnf install ./2-Password-Linux-x86_64.rpm          # Fedora
sudo zypper install ./2-Password-Linux-x86_64.rpm       # openSUSE
sudo pacman -U 2-Password-Linux-x64.pkg.tar.xz          # Arch Linux
tar -xzf 2-Password-Linux-x64.tar.gz                     # Generic archive
flatpak install --user ./2-Password-Linux-x86_64.flatpak # When available from CI
```

- **Ubuntu 24.04+ and AppArmor:** running the AppImage may be blocked due to `unprivileged user namespaces` restrictions.
  Use the DEB or Flatpak package, or apply the AppArmor profile described in [`docs/linux-apparmor.md`](docs/linux-apparmor.md).
  On Ubuntu 22.04 you may need `libfuse2` or `--appimage-extract-and-run`.
- Package/executable names: `2-password-desktop` and `2-password` with a `.desktop` shortcut, and icons in sizes 16–512.

### macOS

- **For now:** use the web version (PWA) from `website/app/index.html` (Safari: File → Add to Dock, or Chrome: Install).
- **Native version (DMG/ZIP):** built on a Mac or via GitHub Actions:
    ```bash
    npm ci
    npm run dist:mac
    # dist/2-Password-1.2.0-mac-x64.dmg   (Intel)
    # dist/2-Password-1.2.0-mac-arm64.dmg (Apple Silicon)
    ```
    Requires macOS 11.0+ (`LSMinimumSystemVersion`). The version is unsigned by default: right-click
    the app and choose **Open**. When signing and notarization secrets are provided in CI, electron-builder signs and notarizes it.

### Chrome OS / ChromeOS Flex

- Open `website/app/index.html` over HTTPS (or localhost) and install it: Chrome menu (⋮) → **Save and share** →
  **Install page as app** (or the "Install app" button at the top of the app). The Service Worker caches the app for offline operation.
- Inside Crostini, you can install the `.deb` package or run the `AppImage`.

---

## 🌐 Website and Web Version (PWA)

```text
website/
├── index.html                 # English LTR landing page (visitor OS detection + SHA-256 checksums section + FAQ)
├── download.html              # Full copy with the same design — Windows 10/11 buttons download 2 Password.exe
├── app-screenshot.png         # Interface screenshot (760×600)
├── app/                       # PWA: index.html, styles.css, renderer.js, core.js, clipboard-policy.js, i18n.js,
│                              #      wordlist.js, web.js, sw.js, manifest.webmanifest, flags/,
│                              #      192/512/apple-touch icons + 1280×720 and 720×1280 screenshots
└── downloads/                 # Fixed-name files + SHA256SUMS.txt + downloads.json
```

- The runtime JavaScript files in `website/app/` (`core.js`, `core/*.js`, `clipboard-policy.js`, `i18n.js`, `wordlist.js`, `renderer.js`, `web.js`, `sw.js`), plus `styles.css`, the `flags/` folder, and `app/index.html`,
  are **generated** from the TypeScript sources in `src/` by `npm run build` and `npm run sync:web` - do not edit them manually (the `tests/site.test.mts` test verifies they match the compiled runtime, and TypeScript sources are never copied).
- `website/download.html` is generated from `website/index.html` via `npm run make:download`; the only difference is replacing
  `2 Password Setup.exe` with `2 Password.exe` in Windows 10/11 links and text (outside the checksum table).
- **PWA manifest**: `id`, `display_override`, two screenshots (`wide` 1280×720 and `narrow` 720×1280),
  shortcuts "Generate Password" and "Passphrase" (`?mode=password|passphrase`).
- **Service Worker v5** (`twopassword-web-v5`): caches the full app shell including `core.js`, the seven `core/*.js` modules before `core.js`, `clipboard-policy.js`, `i18n.js`, `wordlist.js`, and the ten `flags/*.svg` flags,
  uses a cache-first strategy that stores only successful same-origin responses, and falls back to the cached index page only for offline navigations.
- **Deployment via GitHub Pages**: the workflow assembles `_site` from the actual build outputs, then uploads and deploys it.
  To enable it: Settings → Pages → Source: **GitHub Actions**.

---

## 🔒 Security and Privacy

- **No network**: no accounts, ads, or tracking; the desktop CSP blocks any connection (`connect-src 'none'`),
  and the session layer denies all permissions and allows `file://` requests only inside the application directory, `data:` URLs, and `devtools://` only in development mode.
- **Process isolation**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
  `app.enableSandbox()`, `webviewTag: false`, `nodeIntegrationInWorker: false`, `nodeIntegrationInSubFrames: false`,
  `navigateOnDragDrop: false`, `safeDialogs: true`, `enableWebSQL: false`, and a preload restricted to a frozen
  `window.passwordGenerator` interface. All main-frame and sub-frame navigations, redirects, popups, webviews, and
  permission/device-permission requests are denied; packaged builds disable DevTools, block inspector shortcuts,
  ignore `--dev`, and strip Chromium remote-debugging and Node inspector switches (`--inspect`, `--inspect-brk`).
- **Packaged runtime (Electron fuses)**: `runAsNode` disabled, `NODE_OPTIONS` and `--inspect` disabled, cookie
  encryption enabled, `onlyLoadAppFromAsar` and `enableEmbeddedAsarIntegrityValidation` enabled, and the browser
  V8 snapshot fuse disabled. `grantFileProtocolExtraPrivileges` stays enabled while the UI is loaded from `file://`;
  moving to a custom app protocol is tracked as a follow-up so that fuse can be disabled too.
- **Controlled IPC**: limited channels (`clipboard:write-text`, `settings:load`, `settings:save`) with validation of
  the sender, type, and limits.
- **Clipboard**: copying is immediate. With auto-clear enabled, the clipboard is read after 60 seconds (and during a graceful
  quit while a clear is pending) and cleared only if it still holds the copied text. The desktop app verifies through
  Electron's clipboard API; the PWA calls `navigator.clipboard.readText()` and writes an empty string only after an exact
  match, leaving the clipboard untouched when verification is unavailable or denied. Because reading and clearing are separate
  platform calls, a very small race remains if another program writes between the read and the clear.
- **Settings**: the `SettingsStore` class sanitizes values, rejects unknown keys and prototype-pollution payloads,
  caps the file at 64 KB, returns defensive copies, and writes atomically to `userData/settings.json` through an
  exclusively created random-suffix temp file (`0600`, directory `0700` on POSIX; deferred write with `flush` on exit);
  the window position is restored only if it is visible on an available display. Generated passwords are never saved to disk.
- **Updates**: `electron-updater` for **manual** checking only from the application menu, with prereleases and
  downgrades disabled, and disabled in development and in unpackaged builds. It requires setting `publish.owner/repo` in `electron-builder.yml`
  to `GoCraft-sketch/2-Password` (already configured in `package.json` and `electron-builder.yml`).
- **Reporting a vulnerability**: see [`SECURITY.md`](SECURITY.md) for supported versions, scope, and private reporting
  through GitHub Security Advisories. Please do not open public issues for security reports.

---

## 🔏 Signing and Updates (CI Details)

Add the following secrets in the GitHub repository (Settings → Secrets and variables → Actions) as needed:

| Secret                                                       | Usage                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------- |
| `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD`                      | Windows code-signing certificate (`.pfx`/base64) — optional           |
| `MAC_CSC_LINK` / `MAC_CSC_KEY_PASSWORD`                      | macOS Developer ID Application certificate (`.p12`/base64) — optional |
| `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` | Apple notarization — optional                                         |
| `APPLE_API_KEY` / `APPLE_API_KEY_ID` / `APPLE_API_ISSUER`    | App Store Connect API alternative for notarization                    |
| `GPG_PRIVATE_KEY` / `GPG_PASSPHRASE`                         | Signing `SHA256SUMS.txt` (produces `SHA256SUMS.txt.asc`) — optional   |

- **Windows:** `WIN_CSC_LINK`/`WIN_CSC_KEY_PASSWORD` are passed to electron-builder; when absent, the build remains unsigned.
- **macOS:** when `MAC_CSC_LINK` is present, `CSC_IDENTITY_AUTO_DISCOVERY` is enabled automatically, and electron-builder
  notarizes when Apple credentials are present. Without them, the app is built unsigned.
- **Auto-update:** reads `app-update.yml` from the `publish` configuration; replace `owner`/`repo` with the real values,
  then create a release tagged e.g. `v1.2.1` so the workflow uploads the files, `latest.yml`, and `latest-mac.yml`.

---

## 🚀 GitHub Actions

The CI/CD is split across focused workflows so each run only lists jobs that actually execute (no conditionally skipped jobs):

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) - on pull requests to `main`: calls the reusable core workflow (TypeScript build, formatting check, ESLint 10, TypeScript 7.1.2 type check across all scopes, actionlint workflow lint, unit/security/fuzz/site tests, PWA sync check, full dependency audit, SBOM, Windows x64 E2E/build/portable ZIP, Linux x64 packages).
- [`.github/workflows/build.yml`](.github/workflows/build.yml) — on pushes to `main` and manual dispatch from `main`: calls the same core workflow, builds Windows ARM64, Linux ARM64, and Flatpak, then assembles `_site` and deploys GitHub Pages (with optional GPG signing).
- [`.github/workflows/release.yml`](.github/workflows/release.yml) — on `v*` tag pushes: calls the core workflow, builds Windows ARM64, Linux ARM64, and Flatpak, assembles checksums, and creates the GitHub Release outside the protected `github-pages` environment.
- [`.github/workflows/macos.yml`](.github/workflows/macos.yml) — manual `workflow_dispatch` only: macOS DMG/ZIP build for Intel and Apple Silicon with optional signing/notarization and build attestation. Kept separate because GitHub-hosted macOS arm64 runners are capacity-constrained; macOS users can use the PWA meanwhile.
- [`.github/workflows/core.yml`](.github/workflows/core.yml) - reusable `workflow_call` workflow (Node.js 26) defining the `test`, `windows`, and `linux` jobs used by the three workflows above:
    - `test`: `npm run build` + `npm run format:check` + `npm run lint` + `npm run typecheck` (TypeScript 7.1.2 strict checks for the main, renderer, build, and test scopes) + actionlint 1.7.12 (downloaded from the official release and verified against a pinned SHA-256) + `npm test` + verifying that `website/app` is in sync with compiled `src/` output + full `npm audit --audit-level=high` + CycloneDX SBOM generation and `sbom-cyclonedx` artifact upload. Packaging jobs also build the TypeScript output explicitly before invoking `electron-builder`.
    - `windows`: CDP test + Windows 10/11 x64 build (with electron-builder fuses) + portable ZIP package + build attestation.
    - `linux`: five x64 packages on `ubuntu-latest` + build attestation.
- [`.github/workflows/dependency-review.yml`](.github/workflows/dependency-review.yml) - pull requests only: fails when a newly introduced dependency has a high or critical advisory; runs with read-only permissions so fork PRs work.
- [Dependabot](.github/dependabot.yml) - weekly grouped npm (minor/patch) and GitHub Actions update PRs.
- [`.github/workflows/codeql.yml`](.github/workflows/codeql.yml) - CodeQL analysis for GitHub Actions and JavaScript/TypeScript.
- All Actions are pinned to full commit SHAs with version comments, every checkout sets `persist-credentials: false`,
  default permissions are `contents: read` and elevated per job only as needed, and build provenance attestations
  (Sigstore) via `actions/attest-build-provenance` cover the executables. Each run consists only of jobs that run
  unconditionally for its event, so a successful run shows green checks rather than gray "skipped" entries.

> Names such as `windows-11-arm` and `ubuntu-24.04-arm` are official runners for public repositories (this repository
> is public). Build attestations also require a public repository.

---

## 🧪 Tests

| File                                  | Coverage                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/core.test.mts`                 | EFF wordlist, unbiased selection, Fisher-Yates, character-set guarantee, broad exclusion, limits and entropy, Diceware, evaluator, character-set size                                                                                                                                                                                                                                                                                                                    |
| `tests/core-fuzz.test.mts`            | OOP core classes + facade compatibility, `secureRandomIndex` bound validation, deterministic property/fuzz tests for passwords, passphrases (with separator-safe wordlists for hyphenated dictionary words), shuffle, and strength evaluation (including Unicode and a 100k-character input)                                                                                                                                                                             |
| `tests/core-modules.test.mts`         | Focused `src/core/*.ts` UMD modules (constants, secure random, charset policy, entropy, password/passphrase generators, strength estimator) and their compiled output, deterministic direct-class generation, and facade parity with `src/core.ts`                                                                                                                                                                                                                       |
| `tests/application-services.test.mts` | `SettingsRepository`, `I18nService`, `ClipboardService`, and `UpdateService`: persisted/defensive settings, sanitization, localization, verified clipboard auto-clear timers and graceful quit, and safe electron-updater flows with injected fakes                                                                                                                                                                                                                      |
| `tests/electron-modules.test.mts`     | `WindowManager`, `MenuBuilder`, and `IpcController`: fixed-size window enforcement, hardened `webPreferences`, debounced bounds persistence, localized Windows/macOS menus, authorized IPC sender checks, settings sanitization, and missing-service errors                                                                                                                                                                                                              |
| `tests/build-modules.test.mts`        | `ChecksumService`, `PortableZipBuilder`, `WinGetManifestBuilder`, and `SiteAssembler`: deterministic checksums, runnable modern Windows ZIP layout, WinGet manifest validation, size-label refresh, site rules, and historical wrapper exports                                                                                                                                                                                                                           |
| `tests/hardening.test.mts`            | `electronFuses` config, hardened `webPreferences`, navigation/popup/webview/DevTools blocking, session and device permissions, local-only requests, IPC sender validation, frozen preload API, strict CSP and `maxlength` in desktop + web HTML, packaged `--dev`/remote-debugging handling                                                                                                                                                                              |
| `tests/settings-store.test.mts`       | `SettingsStore` class/factory API, sanitization limits and hostile types, prototype-pollution resistance, defensive copies, 64 KB cap, missing-directory creation, atomic writes, acceptance of the ten languages, deferred write and `flush`, corrupted file, POSIX `0600` permissions                                                                                                                                                                                  |
| `tests/i18n.test.mts`                 | The ten languages in display order with their native names and flags, normalization and aliases (`tn`/`aeb` → `ar-TN`), RTL/LTR direction, dictionary completeness and absence of missing strings or mismatched placeholders, font checks, and applying translations to the DOM                                                                                                                                                                                          |
| `tests/clipboard-policy.test.mts`     | Shared clipboard auto-clear policy: exact-match verification, external replacement, failed/denied reads, synchronous and asynchronous clipboard adapters, no blind writes, and static checks that production code clears only through the policy                                                                                                                                                                                                                         |
| `tests/site.test.mts`                 | Version 1.2.0, compiled `src` runtime matching `website/app` (including `core/`, `clipboard-policy.js`, and `flags/`), presence of the ten flags, PWA manifest and screenshot/icon dimensions, Service Worker v5, `download.html` matching, presence of links and assets, validity of SHA-256 and `downloads.json` and the checksum table, and deploy-time refresh of every download size label                                                                          |
| `tests/legacy-retirement.test.mts`    | Retired Windows 7 / 8 / 8.1 build is absent from CI, npm scripts, ZIP/site assembly, runtime code, all 10 translations, download metadata, and support docs; both landing pages contain zero retired-build wording and carry only the neutral Windows 7/8/8.1 unsupported notice                                                                                                                                                                                         |
| `tests/workflow-layout.test.mts`      | Split CI workflows: pull-request CI calls the reusable core workflow, `main` publishes Pages, `v*` tags create releases, macOS is manual, and no workflow keeps job-level conditions that would display gray skipped checks                                                                                                                                                                                                                                              |
| `tests/workflow-security.test.mts`    | Every external Action pinned to a 40-hex SHA with a version comment, top-level read-only permissions, concurrency, forbidden triggers, `persist-credentials: false` on every checkout, Dependabot ecosystems/schedule, pull-request-only Dependency Review with read-only token, pinned Prettier/actionlint/TypeScript configuration and CI steps, full TypeScript migration scopes/declarations/module files, shared IPC channels, and toolchain documentation metadata |
| `tests/sbom-builder.test.mts`         | `CycloneDxSbomBuilder` validates npm SBOM output and rejects invalid or unexpected documents; refuses `--out` paths outside the project root; CLI ignores a malicious `npm_execpath` and writes a real CycloneDX SBOM                                                                                                                                                                                                                                                    |
| `tests/desktop.e2e.mts`               | Running Electron via CDP: generation, passphrase, batches (including trimming when the batch size shrinks), hiding (including the strength input type), evaluation, settings, the ten-language menu with flags and native names and its keyboard navigation and RTL/LTR direction for each language, dark theme, saving, copying and verified automatic clipboard clearing (including externally replaced clipboard and graceful-quit cases), shortcuts                  |

`npm test` runs only the compiled `tests/*.test.mjs` suites; the desktop test is compiled from `tests/desktop.e2e.mts` and run via `npm run test:e2e`.

---

## 🗂️ Project Structure

```text
├── main.ts                      # Composition root: app lifecycle, security wiring, window/menu/IPC assembly (compiled to main.js)
├── preload.ts                   # Frozen secure bridge (contextBridge) (compiled to preload.js)
├── settings-store.ts            # SettingsStore class: atomic writes, validation, limits, defensive copies (compiled to settings-store.js)
├── application/                 # Services (TypeScript): settings-repository, i18n-service, clipboard-service, update-service
├── electron/                    # Adapters (TypeScript): window-manager, menu-builder, ipc-controller
├── build/                       # Build layer (TypeScript .mts compiled to .mjs): site-assembler, checksum-service, portable-zip-builder, winget-manifest-builder
├── src/
│   ├── index.html               # Application UI shell (localized to 10 languages) + strict CSP
│   ├── core.ts                  # Public PasswordCore facade composed from src/core/*.ts (shared UMD, compiled to core.js)
│   ├── core/                    # Focused UMD modules (.ts compiled to .js): constants, secure-random, charset-policy, entropy-calculator, password-generator, passphrase-generator, strength-estimator
│   ├── clipboard-policy.ts      # Shared clipboard auto-clear policy: read-and-verify before clearing (shared UMD, compiled to clipboard-policy.js)
│   ├── i18n.ts                  # 10-language dictionaries + translation application and RTL/LTR direction (compiled to i18n.js)
│   ├── flags/                   # The ten language flags (SVG) + flag-icons license
│   ├── wordlist.ts              # EFF 7,776-word list (compiled to wordlist.js)
│   ├── renderer.ts              # UI logic, including the language dropdown menu (compiled to renderer.js)
│   ├── web.ts / sw.ts           # PWA page bootstrap and Service Worker (compiled to web.js / sw.js and synced to website/app/)
│   ├── styles.css               # Styles + dark/light theme + language menu
├── assets/                      # Icons (icon.ico, icon.png, icons/16..512)
├── scripts/                     # Thin CLIs/wrappers (.mts compiled to .mjs): sync-web, make-download-page, checksums, assemble-site, make-sbom, make-portable-zips, winget-manifests, winget-install-local, screenshots, build-linux-wsl.sh
├── winget-manifests/            # Generated WinGet manifests (version, installer, locale) ready for submission to winget-pkgs
├── tests/                       # node:test suites and e2e (.mts compiled to .mjs)
├── website/                     # Landing page + download.html + PWA + downloads
├── docs/
│   ├── banner.png               # README hero banner (1600x500, English)
│   ├── screenshot.png           # English application screenshot (760x600)
│   ├── screenshots/             # Gallery: passphrase, language menu, dark settings, website pages
│   ├── architecture.png         # Rendered architecture diagram (source: architecture.svg)
│   ├── source-map.md            # File-by-file source code map
│   ├── linux-apparmor.md        # Fix for the AppArmor issue on Ubuntu 24.04+
├── electron-builder.yml         # Base configuration (Windows, Linux, macOS, multilingual NSIS, publish, electronFuses)
├── electron-builder.legacy.yml  # Historical reference configuration only (not used for new releases)
├── electron-builder.flatpak.yml # Flatpak x86_64
├── electron-builder.arm64.yml   # Windows ARM64
├── electron-builder.linux-arm64.yml  # Linux ARM64
├── .nvmrc                       # Node.js 26 for local development
├── eslint.config.mjs           # ESLint 10 flat config across the TypeScript sources (app, shared, build, scripts, tests)
├── .prettierrc.json            # Prettier formatting rules (TS/MTS/JSON/YAML/Markdown)
├── .prettierignore             # Compiled output, generated/synced, data, and static HTML/CSS exclusions
├── tsconfig.base.json          # Shared strict TypeScript 7.1.2 emit options (strict, noImplicitAny, strictNullChecks, noUnusedLocals, noEmitOnError)
├── tsconfig.json               # Solution entry referencing the four scope configs
├── tsconfig.main.json          # Electron main scope: main/preload/settings + application/ + electron/ (Node.js types, no DOM)
├── tsconfig.renderer.json      # Renderer/PWA scope: src/core.ts, src/core/, renderer, web, sw, shared browser scripts (DOM types, no Node.js types)
├── tsconfig.build.json         # Node ESM build-script scope: build/**/*.mts + scripts/**/*.mts (NodeNext, Node.js types)
├── tsconfig.test.json          # Node ESM test scope: tests/**/*.mts (NodeNext, Node.js types)
├── types/
│   ├── shared/                 # IPC channels/bridge, settings, core, core-module, and UMD facade contracts
│   ├── main/                   # Electron main-process boundary declarations
│   ├── renderer/               # Renderer/PWA globals (Window bridge and shared modules)
├── .github/workflows/           # ci.yml, core.yml, build.yml, release.yml, macos.yml, codeql.yml, dependency-review.yml
├── .github/dependabot.yml       # Weekly npm and GitHub Actions updates
├── CHANGELOG.md
├── README.md
```
