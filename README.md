# 🔐 2 Password — Password Generator & Strength Evaluator (Desktop + Web PWA)

![2 Password — Password & Passphrase Generator banner](docs/banner.png)

[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-1.2.0-2563eb.svg)](CHANGELOG.md)
[![Electron](https://img.shields.io/badge/Electron-45.8.2%20%7C%2022.3.27%20Legacy-47848F?logo=electron&logoColor=white)](package.json)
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
- **Security hardening**: sandboxed execution, single-instance lock, strict CSP, IPC restricted to the trusted sender, rejection of session permissions and external navigation.
- **Multilingual Windows installer** (7 built-in languages), trimming Chromium language packs to the supported ones (`ar`, `en-US`, `zh-CN`, `de`, `tr`, `fr`, `es`, `hi`), and `maximum` compression.
- **Linux**: icons 16–512, English `.desktop` metadata, optional Flatpak bundle, and ARM64 builds.
- **CI/CD**: tests, builds for all platforms (including macOS, ARM64, and Flatpak), optional GPG signing,
  build provenance attestations, GitHub Pages deployment, and automatic release on tags, with Actions pinned to commit SHAs.

The full changelog is in [`CHANGELOG.md`](CHANGELOG.md).

---

## 📸 Screenshots

All screenshots show the English interface.

| Password generation | Diceware passphrase mode |
| --- | --- |
| ![Password generation](docs/screenshot.png) | ![Diceware passphrase mode](docs/screenshots/passphrase-mode.png) |

| Globe language menu (10 languages) | Dark theme and settings |
| --- | --- |
| ![Globe language menu](docs/screenshots/language-menu.png) | ![Dark theme and settings](docs/screenshots/settings-dark.png) |

| English landing page | Feature overview |
| --- | --- |
| ![English landing page](docs/screenshots/website-landing.png) | ![Landing page features section](docs/screenshots/website-features.png) |

| SHA-256 checksum table | Mobile PWA layout |
| --- | --- |
| ![SHA-256 checksum table](docs/screenshots/website-checksums.png) | <img src="website/app/screenshot-mobile.png" alt="Mobile PWA screenshot" width="230"> |

> Regenerate the website screenshots, `docs/screenshot.png`, and the complete `docs/screenshots/` gallery with `npm run screenshots`.

---

## 🏗️ Architecture

![2 Password 1.2.0 architecture overview](docs/architecture.png)

- **Desktop app** (`main.js`, `preload.js`, `src/`): a fixed 760×600 window, sandboxed renderer, strict Content Security Policy, a narrow validated IPC surface, and fully offline operation.
- **Shared core and policy** (`src/core.js`, `src/clipboard-policy.js`, `src/i18n.js`, `src/wordlist.js`): one generation, evaluation, clipboard-safety policy, and localization layer used directly by the desktop renderer and synchronized into `website/app/` for the PWA by `scripts/sync-web.mjs` (parity is enforced by `tests/site.test.mjs`).
- **Website and PWA** (`website/`): self-contained English landing page, generated direct-download page, SHA-256 integrity tables, an installable offline PWA with Service Worker v4, and fixed-name downloadable builds.
- **Automation** (`.github/workflows/build.yml` + npm scripts): unit/site/desktop tests, multi-platform electron-builder targets, site assembly, checksum generation, WinGet manifest validation, GitHub Pages deployment, and tagged GitHub Releases.

The editable diagram source is [`docs/architecture.svg`](docs/architecture.svg).

---

## 🌍 Platforms and Build Status

| Platform | Version | Status | Notes |
| --- | --- | --- | --- |
| **Windows 10 / 11** (x64) | Electron 45.8.2 — Setup + Portable | ✅ Built and tested locally | Multilingual NSIS installer + portable version. Unsigned by default → SmartScreen: **More info → Run anyway**. |
| **Windows 7 / 8 / 8.1** (x64) | Electron 22.3.27 — Legacy Setup + Portable | ✅ Built locally | ⚠️ Electron 22 is end-of-life (EOL) and receives no security fixes. Auto-update is disabled in it. |
| **Linux** (x64) | Electron 45.8.2 — AppImage / DEB / RPM / pacman / tar.gz | ✅ Built and tested locally (via WSL) | See the AppArmor section below for running the AppImage on Ubuntu 24.04+. |
| **macOS** (Intel x64 + Apple Silicon arm64) | Electron 45.8.2 — DMG + ZIP | ⚙️ Built via GitHub Actions (requires a Mac or CI) | The web version (PWA) works immediately on macOS. Signing and notarization are automatic when Apple secrets are provided. |
| **Chrome OS / ChromeOS Flex** | Web PWA + Linux packages via Crostini | ✅ Via the browser | Install the PWA from Chrome, or use the `.deb`/AppImage inside Crostini. |
| **Windows ARM64** | `electron-builder.arm64.yml` | ⚙️ CI only (`windows-11-arm`, public repository) | Automatically added to downloads when built. |
| **Linux ARM64** | `electron-builder.linux-arm64.yml` | ⚙️ CI only (`ubuntu-24.04-arm`, public repository) | AppImage / DEB / RPM / tar.gz. |
| **Linux Flatpak** (x86_64) | `electron-builder.flatpak.yml` | ⚙️ CI only (`flatpak-builder`) | Limited permissions: no full access to the user's home directory and no network. |

> **Explicit note:** macOS, ARM64, and Flatpak builds cannot be produced on a Windows machine; their configurations
> and CI workflows are ready, but their outputs are generated when Actions run in a real GitHub repository. Commercial
> signing for Windows and macOS requires certificates/a developer account from the user, and auto-update requires
> setting the real `owner`/`repo` in `electron-builder.yml`.

---

## 📦 Downloads and Integrity Verification

All downloadable files are collected in `website/downloads/` under **fixed names not tied to the version number**
(generated by `scripts/assemble-site.mjs` from the actual build outputs):

| File | Platform / Format |
| --- | --- |
| `2 Password Setup.exe` | Windows 10/11 — Setup (EXE) |
| `2 Password.exe` | An exact copy of Setup downloaded from `website/download.html` |
| `2-Password-Portable.exe` | Windows 10/11 — Portable |
| `2-Password-Portable.zip` | Windows 10/11 — Compressed ZIP archive: extract it, then run `2 Password.exe` without installation |
| `2-Password-Legacy-Setup.exe` | Windows 7/8/8.1 — Legacy Setup |
| `2-Password-Legacy-Portable.exe` | Windows 7/8/8.1 — Legacy Portable |
| `2-Password-Legacy-Portable.zip` | Windows 7/8/8.1 — Compressed ZIP archive for the Legacy version |
| `2-Password-Linux-x86_64.AppImage` | Linux — AppImage |
| `2-Password-Linux-amd64.deb` | Ubuntu / Debian |
| `2-Password-Linux-x86_64.rpm` | Fedora / openSUSE |
| `2-Password-Linux-x64.pkg.tar.xz` | Arch Linux (pacman) |
| `2-Password-Linux-x64.tar.gz` | Generic Linux archive |
| `2-Password-Linux-x86_64.flatpak` | Flatpak (from CI) |
| `2-Password-Setup-arm64.exe` / `2-Password-Portable-arm64.exe` | Windows ARM64 (from CI) |
| `2-Password-Linux-arm64.AppImage` / `.deb` / `aarch64.rpm` / `arm64.tar.gz` | Linux ARM64 (from CI) |
| `2-Password-mac-x64.dmg` / `2-Password-mac-arm64.dmg` (+ `.zip`) | macOS (from CI) |

- **`SHA256SUMS.txt`**, **`downloads.json`**, and **`SHA256SUMS.txt.asc`** (GPG when enabled in CI): generated automatically
  via `scripts/checksums.mjs`, and the checksum table is displayed in the "Integrity Verification" section of `website/index.html`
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

Requirements: Node.js 22+ (also developed and tested on Node 26) and npm.

```bash
npm ci
npm start          # Run the application
npm run dev        # Run with developer tools
npm test           # Unit tests + site tests (node:test)
npm run test:e2e   # Desktop integration test via CDP (requires a graphical interface)
```

### Build and Release Commands

| Command | Function |
| --- | --- |
| `npm run dist:win` | Build modern Windows (NSIS + Portable) into `dist/` |
| `npm run dist:legacy` | Build Windows Legacy (Electron 22.3.27) |
| `npm run zip:win` | Create the two ZIP files `2-Password-1.2.0-win-x64.zip` and `2-Password-Legacy-1.2.0-win-x64.zip` from the `win-unpacked` folders |
| `npm run dist:mac` | Build macOS (dmg + zip, x64 + arm64) — on a Mac |
| `npm run dist:linux` | Build the five Linux packages (AppImage, deb, rpm, pacman, tar.gz) — on Linux/WSL |
| `npm run dist:linux:flatpak` | Build Flatpak (requires `flatpak-builder` and runtimes) |
| `npm run dist:linux:arm64` / `npm run dist:win:arm64` | Build ARM64 (on ARM hardware or CI) |
| `npm run sync:web` | Sync the shared `src/` files to `website/app/` and generate `website/app/index.html` |
| `npm run make:download` | Generate `website/download.html` from `website/index.html` |
| `npm run checksums` | Generate `SHA256SUMS.txt` and `downloads.json` for the downloads folder |
| `npm run assemble:site` | Assemble `website/` (or `--out _site`) from `dist/` outputs and update the checksum table |
| `npm run winget:manifests` | Generate the three WinGet manifests (`--owner <user> --repo <repo>`) in `winget-manifests/` |
| `npm run winget:install` | Install the latest version locally via WinGet: temporary manifest + local HTTP server + SHA-256 verification |
| `npm run screenshots` | Update the PWA screenshots, the website interface image, `docs/screenshot.png`, and the `docs/screenshots/` gallery via headless Chrome/Edge |

Example of a full local build on Windows:

```powershell
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npx electron-builder --win --publish never --config.directories.output=dist/win-modern
npx electron-builder --config electron-builder.legacy.yml --win --publish never --config.directories.output=dist/win-legacy
```

Inside WSL (Kali/Ubuntu) to build Linux packages and copy them to `dist-linux/`:

```bash
bash scripts/build-linux-wsl.sh
# Or: bash scripts/build-linux-wsl.sh --config electron-builder.flatpak.yml flatpak
```

> Each build uses a separate output folder (`dist/win-modern`, `dist/win-legacy`, `dist/linux-x64`, ...)
> because electron-builder cleans the output folder before building.

### Application Branding in the Windows Installer
The NSIS installer (modern and Legacy) uses the application's own logo in all installation locations instead of the default NSIS icons:

| Asset | Usage |
| --- | --- |
| `assets/installerIcon.ico` | Installer file icon (same as `assets/icon.ico` at all sizes 16–256) |
| `assets/uninstallerIcon.ico` | Uninstaller icon and the application icon in "Installed apps" |
| `assets/installerHeaderIcon.ico` | Header/bar icon in quick install modes |
| `assets/installerSidebar.bmp` / `assets/uninstallerSidebar.bmp` | Sidebar wizard strip (164×314) on the finish page and uninstall pages |
| `assets/installerHeader.bmp` | Page header (150×57) displaying the logo and the name 2 Password |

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
  The `scripts/winget-install-local.mjs` script generates a temporary WinGet manifest, serves `2 Password Setup.exe` over a local HTTP server on `127.0.0.1`, then runs `winget install --manifest` with SHA-256 checksum verification. Local manifests must be enabled once with administrator privileges:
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

### Windows 7 / 8 / 8.1 (Legacy)
- `2-Password-Legacy-Setup.exe`, `2-Password-Legacy-Portable.exe`, or the compressed `2-Password-Legacy-Portable.zip` file (extract it, then run `2 Password.exe`).
- Built on **Electron 22.3.27** (the last version supporting Windows 7/8). **Warning:** Electron 22 is officially
  end-of-life and receives no security updates; use it only when upgrading to Windows 10/11 is not possible, or use the web version.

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

- The files `website/app/core.js`, `clipboard-policy.js`, `i18n.js`, `wordlist.js`, `renderer.js`, `styles.css`, the `flags/` folder, and `app/index.html`
  are **generated** from `src/` via `npm run sync:web` — do not edit them manually (the `tests/site.test.mjs` test verifies they match).
- `website/download.html` is generated from `website/index.html` via `npm run make:download`; the only difference is replacing
  `2 Password Setup.exe` with `2 Password.exe` in Windows 10/11 links and text (outside the checksum table).
- **PWA manifest**: `id`, `display_override`, two screenshots (`wide` 1280×720 and `narrow` 720×1280),
  shortcuts "Generate Password" and "Passphrase" (`?mode=password|passphrase`).
- **Service Worker v4**: caches the full app shell including `core.js`, `clipboard-policy.js`, `i18n.js`, `wordlist.js`, and the ten `flags/*.svg` flags,
  and uses a cache-first strategy with network update on success.
- **Deployment via GitHub Pages**: the workflow assembles `_site` from the actual build outputs, then uploads and deploys it.
  To enable it: Settings → Pages → Source: **GitHub Actions**.

---

## 🔒 Security and Privacy

- **No network**: no accounts, ads, or tracking; the desktop CSP blocks any connection (`connect-src 'none'`),
  and the session layer denies all permissions and allows only `file://`, `devtools://`, and `data:` requests.
- **Process isolation**: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
  `app.enableSandbox()`, and a preload restricted to a frozen `window.passwordGenerator` interface.
- **Controlled IPC**: limited channels (`clipboard:write-text`, `settings:load`, `settings:save`) with validation of
  the sender, type, and limits.
- **Clipboard**: copying is immediate. With auto-clear enabled, the clipboard is read after 60 seconds (and during a graceful
  quit while a clear is pending) and cleared only if it still holds the copied text. The desktop app verifies through
  Electron's clipboard API; the PWA calls `navigator.clipboard.readText()` and writes an empty string only after an exact
  match, leaving the clipboard untouched when verification is unavailable or denied. Because reading and clearing are separate
  platform calls, a very small race remains if another program writes between the read and the clear.
- **Settings**: values are sanitized and written atomically to `userData/settings.json` (deferred write with `flush` on exit);
  the window position is restored only if it is visible on an available display. Generated passwords are never saved to disk.
- **Updates**: `electron-updater` for **manual** checking only from the application menu, and disabled in the Legacy version
  (Electron 22), in development, and in unpackaged builds. It requires setting `publish.owner/repo` in `electron-builder.yml`
  to `GoCraft-sketch/2-Password` (already configured in `package.json` and `electron-builder.yml`).
- **Reporting a vulnerability**: see [`SECURITY.md`](SECURITY.md) for supported versions, scope, and private reporting
  through GitHub Security Advisories. Please do not open public issues for security reports.

---

## 🔏 Signing and Updates (CI Details)

Add the following secrets in the GitHub repository (Settings → Secrets and variables → Actions) as needed:

| Secret | Usage |
| --- | --- |
| `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` | Windows code-signing certificate (`.pfx`/base64) — optional |
| `MAC_CSC_LINK` / `MAC_CSC_KEY_PASSWORD` | macOS Developer ID Application certificate (`.p12`/base64) — optional |
| `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` | Apple notarization — optional |
| `APPLE_API_KEY` / `APPLE_API_KEY_ID` / `APPLE_API_ISSUER` | App Store Connect API alternative for notarization |
| `GPG_PRIVATE_KEY` / `GPG_PASSPHRASE` | Signing `SHA256SUMS.txt` (produces `SHA256SUMS.txt.asc`) — optional |

- **Windows:** `WIN_CSC_LINK`/`WIN_CSC_KEY_PASSWORD` are passed to electron-builder; when absent, the build remains unsigned.
- **macOS:** when `MAC_CSC_LINK` is present, `CSC_IDENTITY_AUTO_DISCOVERY` is enabled automatically, and electron-builder
  notarizes when Apple credentials are present. Without them, the app is built unsigned.
- **Auto-update:** reads `app-update.yml` from the `publish` configuration; replace `owner`/`repo` with the real values,
  then create a release tagged e.g. `v1.2.1` so the workflow uploads the files, `latest.yml`, and `latest-mac.yml`.

---

## 🚀 GitHub Actions

The file [`.github/workflows/build.yml`](.github/workflows/build.yml) includes the following jobs:

- `test`: `npm test` + verifying that `website/app` is in sync with `src/` + `npm audit --omit=dev`.
- `windows`: CDP test + modern and Legacy Windows builds in two separate folders + build attestation.
- `windows-arm64`: ARM64 build on `windows-11-arm` (public repository, on push to `main` or tags, or manual dispatch).
- `macos`: optional DMG/ZIP build for Intel and Apple Silicon with optional signing/notarization + build attestation.
  It is opt-in (`workflow_dispatch` or the `ENABLE_MACOS` repository variable set to `true`) because GitHub-hosted
  macOS arm64 runners are capacity-constrained and can cancel queued jobs; macOS users can use the PWA meanwhile.
- `linux`: five x64 packages on `ubuntu-latest` + build attestation.
- `linux-arm64`: ARM64 packages on `ubuntu-24.04-arm` (public repository).
- `flatpak`: Flatpak bundle build on `ubuntu-latest` with 24.08 runtimes.
- `pages`: on push to `main` only: download all artifacts, assemble `_site`, optional GPG signing, and deploy GitHub Pages.
- `release`: on `v*` tag pushes: download all artifacts, assemble checksums, collect the release files, and create the
  GitHub Release. It runs outside the protected `github-pages` environment so tags are not blocked by Pages rules.
- All Actions are pinned to commit SHAs, default permissions are `contents: read` and elevated per job as needed,
  and build provenance attestations (Sigstore) via `actions/attest-build-provenance` for the executables.

> Names such as `windows-11-arm` and `ubuntu-24.04-arm` are official runners for public repositories; in private
> repositories, ARM64 jobs are skipped automatically. Build attestations also require a public repository.

---

## 🧪 Tests

| File | Coverage |
| --- | --- |
| `tests/core.test.mjs` | EFF wordlist, unbiased selection, Fisher–Yates, character-set guarantee, broad exclusion, limits and entropy, Diceware, evaluator, character-set size |
| `tests/settings-store.test.mjs` | Settings sanitization and limits, acceptance of the ten languages, saving/restoring/resetting `settings.json`, deferred write and `flush`, corrupted file |
| `tests/i18n.test.mjs` | The ten languages in display order with their native names and flags, normalization and aliases (`tn`/`aeb` → `ar-TN`), RTL/LTR direction, dictionary completeness and absence of missing strings or mismatched placeholders, font checks, and applying translations to the DOM |
| `tests/clipboard-policy.test.mjs` | Shared clipboard auto-clear policy: exact-match verification, external replacement, failed/denied reads, synchronous Legacy and asynchronous Electron/PWA adapters, no blind writes, and static checks that production code clears only through the policy |
| `tests/site.test.mjs` | Version 1.2.0, `src` matching `website/app` (including `clipboard-policy.js` and `flags/`), presence of the ten flags, PWA manifest and screenshot/icon dimensions, Service Worker v4, `download.html` matching, presence of links and assets, validity of SHA-256 and `downloads.json` and the checksum table, and deploy-time refresh of every download size label |
| `tests/desktop.e2e.mjs` | Running Electron via CDP: generation, passphrase, batches, hiding, evaluation, settings, the ten-language menu with flags and native names and its keyboard navigation and RTL/LTR direction for each language, dark theme, saving, copying and verified automatic clipboard clearing (including externally replaced clipboard and graceful-quit cases), shortcuts |

`npm test` runs only the `*.test.mjs` tests; the desktop test is run via `npm run test:e2e`.

---

## 🗂️ Project Structure

```text
├── main.js                      # Main process: window, menu, IPC, clipboard, updates, WebContents hardening
├── preload.js                   # Frozen secure bridge (contextBridge)
├── settings-store.js            # Atomic settings store + value and limit sanitization
├── src/
│   ├── index.html               # Application UI shell (localized to 10 languages) + strict CSP
│   ├── core.js                  # Generation and evaluation core (shared UMD)
│   ├── clipboard-policy.js      # Shared clipboard auto-clear policy: read-and-verify before clearing (shared UMD)
│   ├── i18n.js                  # 10-language dictionaries + translation application and RTL/LTR direction
│   ├── flags/                   # The ten language flags (SVG) + flag-icons license
│   ├── wordlist.js              # EFF 7,776-word list
│   ├── renderer.js              # UI logic (including the language dropdown menu)
│   └── styles.css               # Styles + dark/light theme + language menu
├── assets/                      # Icons (icon.ico, icon.png, icons/16..512)
├── scripts/                     # sync-web, make-download-page, checksums, assemble-site, make-portable-zips, winget-manifests, winget-install-local, screenshots, build-linux-wsl.sh
├── winget-manifests/            # Generated WinGet manifests (version, installer, locale) ready for submission to winget-pkgs
├── tests/                       # node:test tests + e2e
├── website/                     # Landing page + download.html + PWA + downloads
├── docs/
│   ├── banner.png               # README hero banner (1600×500, English)
│   ├── screenshot.png           # English application screenshot (760×600)
│   ├── screenshots/             # Gallery: passphrase, language menu, dark settings, website pages
│   ├── architecture.png         # Rendered architecture diagram (source: architecture.svg)
│   ├── source-map.md            # File-by-file source code map
│   └── linux-apparmor.md        # Fix for the AppArmor issue on Ubuntu 24.04+
├── electron-builder.yml         # Base configuration (Windows, Linux, macOS, multilingual NSIS, publish)
├── electron-builder.legacy.yml  # Windows 7/8/8.1 (Electron 22.3.27)
├── electron-builder.flatpak.yml # Flatpak x86_64
├── electron-builder.arm64.yml   # Windows ARM64
├── electron-builder.linux-arm64.yml  # Linux ARM64
├── .github/workflows/build.yml  # Full CI/CD
├── .github/dependabot.yml       # Weekly npm and GitHub Actions updates
├── CHANGELOG.md
└── README.md
```

---

## ⚠️ Notes and Known Limitations

- **Signing:** not enabled locally (no certificates); the configuration and documentation are ready to enable it via secrets.
- **macOS / ARM64 / Flatpak:** not built locally on Windows; the workflow is ready to build them on GitHub.
- **Auto-update:** `publish` is configured for `GoCraft-sketch/2-Password`; update checks are triggered manually from the application menu and are disabled in the Legacy build, in development, and in unpackaged builds. Publishing a release tagged with a higher version (for example `v1.2.1`) provides the update metadata (`latest.yml`).
- **WinGet:** local installation via `npm run winget:install` works out of the box (requires enabling `LocalManifestFiles` once). Appearing in the public WinGet catalog (`winget install Abdo.TwoPassword`) requires publishing the installer to the public GitHub Releases page and getting a Pull Request accepted in `microsoft/winget-pkgs`; the manifests are prepared in `winget-manifests/` and validated with `winget validate`.
- **Repository:** the public source repository is [github.com/GoCraft-sketch/2-Password](https://github.com/GoCraft-sketch/2-Password). Pushing a `v*` tag triggers the CI job that creates the GitHub Release and attaches the build outputs.
- **Linux packages are not digitally signed at the package level** (DEB/RPM/pacman); always verify the checksums.
