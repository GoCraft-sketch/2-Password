# 🌐 2 Password website (landing page + direct download + PWA)

This folder contains the complete static website (HTML/CSS/JS only, no build step), ready to deploy on
GitHub Pages or any HTTPS host.

```text
website/
├── index.html                 # English LTR landing page (version 1.2.0)
├── download.html              # Complete identical copy that downloads 2 Password.exe instead of Setup.exe
├── icon.png                   # Page icon
├── app-screenshot.png         # Application interface screenshot (760×600) — generated via npm run screenshots
├── app/                       # Installable web version (PWA)
│   ├── index.html             # Generated from src/index.html via scripts/sync-web.mjs
│   ├── styles.css, renderer.js, core.js, clipboard-policy.js, i18n.js, wordlist.js   # Copied from src/
│   ├── flags/                 # Flags of the ten languages (SVG) copied from src/flags/
│   ├── web.js                 # Install button and Service Worker registration
│   ├── manifest.webmanifest   # id, display_override, icons, wide/narrow screenshots, shortcuts
│   ├── sw.js                  # Service Worker (cache twopassword-web-v4)
│   ├── icon-192.png, icon-512.png, apple-touch-icon.png
│   ├── screenshot-wide.png    # 1280×720 (form_factor: wide)
│   └── screenshot-mobile.png  # 720×1280 (form_factor: narrow)
└── downloads/
    ├── SHA256SUMS.txt         # SHA-256 checksums in sha256sum format
    ├── downloads.json         # Name/size/checksum (read by the interface and scripts)
    ├── .gitkeep
    └── <static download files>  # assembled locally or in CI and not pushed to Git
```

## The two pages: `index.html` and `download.html`

- **`index.html`**: The complete landing page (hero section, features, platform cards, installation steps,
  FAQ, an «Integrity verification» section for SHA-256 checksums, then the final call-to-action and footer).
  The main download button automatically detects the visitor's system (Windows 10/11, Linux, macOS, Chrome OS; Windows 7/8/8.1 is directed to the web app).
- **`download.html`**: Exactly the same page (same design, sections, scripts, and checksum table),
  with the only difference being that the Windows 10/11 links download **`2 Password.exe`** (an identical copy of
  `2 Password Setup.exe`) instead of `2 Password Setup.exe`.
- `download.html` is generated automatically:

    ```bash
    npm run make:download
    # or: node scripts/make-download-page.mjs
    ```

    The script replaces `2%20Password%20Setup.exe` → `2%20Password.exe` and `2 Password Setup.exe` →
    `2 Password.exe` throughout the page **except** for the block between
    `<!-- CHECKSUMS:START -->` and `<!-- CHECKSUMS:END -->` so that the checksum table remains identical on both pages.
    Do not edit `download.html` manually; edit `index.html` then regenerate.

## Stable download filenames

All links on both pages use stable names independent of the version number:

| Link                                                                                          | File                      | Platform                                                         |
| --------------------------------------------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------- |
| `downloads/2%20Password%20Setup.exe`                                                          | `2 Password Setup.exe`    | Windows 10/11 — Setup                                            |
| `downloads/2%20Password.exe`                                                                  | `2 Password.exe`          | Windows 10/11 — same installer for the `download.html` page      |
| `downloads/2-Password-Portable.exe`                                                           | `2-Password-Portable.exe` | Windows 10/11 — Portable                                         |
| `downloads/2-Password-Portable.zip`                                                           | `2-Password-Portable.zip` | Windows 10/11 — compressed ZIP (unzip then run `2 Password.exe`) |
| `downloads/2-Password-Linux-x86_64.AppImage`                                                  | AppImage                  | Linux x64                                                        |
| `downloads/2-Password-Linux-amd64.deb`                                                        | DEB                       | Ubuntu/Debian                                                    |
| `downloads/2-Password-Linux-x86_64.rpm`                                                       | RPM                       | Fedora/openSUSE                                                  |
| `downloads/2-Password-Linux-x64.pkg.tar.xz`                                                   | pacman                    | Arch                                                             |
| `downloads/2-Password-Linux-x64.tar.gz`                                                       | tar.gz                    | Generic Linux                                                    |
| `downloads/2-Password-Linux-x86_64.flatpak`                                                   | Flatpak                   | Linux (from CI)                                                  |
| `downloads/2-Password-Setup-arm64.exe` / `2-Password-Portable-arm64.exe`                      | Windows ARM64             | from CI                                                          |
| `downloads/2-Password-Linux-arm64.AppImage` / `-arm64.deb` / `-aarch64.rpm` / `-arm64.tar.gz` | Linux ARM64               | from CI                                                          |
| `downloads/2-Password-mac-x64.dmg` / `2-Password-mac-arm64.dmg` (and `.zip`)                  | macOS                     | from CI                                                          |

> Binary files are excluded from Git (`.gitignore`) because their size exceeds 100 MB; the version published to
> GitHub Pages is built in CI from the actual build outputs. Locally, run `npm run assemble:site` after building.

## Assembling the website and updating checksums

```bash
# 1) Build the outputs in dist/ (Windows 10/11 + Linux ...)
# 2) Assemble them into website/downloads with stable names and update the table:
npm run assemble:site

# Or create a standalone deployment copy in _site (used in CI):
node scripts/assemble-site.mjs --artifacts dist --out _site

# To recompute SHA256SUMS.txt and downloads.json only:
npm run checksums
```

What does `scripts/assemble-site.mjs` do?

1. Recursively searches inside `--artifacts` (default `dist`) for the latest version of each output (by semantic version).
2. Copies the required outputs (Windows x64 and the five Linux x64 ones) with stable names, and also copies
   `2 Password Setup.exe` to `2 Password.exe`; optional outputs (Flatpak, ARM64, macOS)
   are copied if present and silently skipped if not built.
3. Deletes any unknown old download files, then generates `SHA256SUMS.txt` and `downloads.json`.
4. Replaces the content of the checksum table between the `<!-- CHECKSUMS:START -->` and `<!-- CHECKSUMS:END -->` markers
   in `index.html` and `download.html` (the same table on both pages).
5. Refreshes every human-readable download size on both pages (hero button, platform cards, FAQ copy, call-to-action, and
   the `PROFILES` object in the inline script) from the assembled files, so the deployed pages always match the files
   actually served by that build. The checksum table and sizes are therefore regenerated on every CI build and can differ
   from the tagged GitHub Release assets, which ship their own `SHA256SUMS.txt`.

### Download sizes

Download sizes are no longer maintained by hand. `scripts/assemble-site.mjs` exports `syncSizeLabels(html, files)` and
runs it on both pages after updating the checksum table; `tests/site.test.mjs` covers the refresh with a regression test
using the sizes observed on the live Pages build. If you edit the size labels in `index.html` manually, keep the
`<file name> • <size>` format so the refresh can find them, then run `npm run make:download`.

## Syncing with the application code

```bash
npm run sync:web          # copy core.js/clipboard-policy.js/i18n.js/wordlist.js/renderer.js/styles.css + flags/ + generate app/index.html
npm run screenshots       # update app-screenshot.png + screenshot-wide.png + screenshot-mobile.png (headless Chrome)
```

- `scripts/sync-web.mjs` builds `website/app/index.html` from `src/index.html`: it replaces the desktop CSP
  with the web policy (`connect-src 'self'` + manifest/worker), and adds PWA tags, `web.js`, a top bar
  (back link + install button), and an informational footer.
- Do not edit the shared files in `website/app/` manually; the `tests/site.test.mjs` test fails if they differ from `src/`.

## PWA

- **Manifest** (`app/manifest.webmanifest`): `id: "./"`, `start_url`, `scope`, `display: standalone`,
  `display_override: ["standalone", "minimal-ui"]`, `lang: en`, `dir: ltr`, 192/512 icons (any + maskable),
  two screenshots (`screenshot-wide.png` 1280×720 `wide`, `screenshot-mobile.png` 720×1280 `narrow`),
  and two shortcuts: «Generate password» (`?mode=password`) and «Passphrase (Diceware)» (`?mode=passphrase`).
- **Service Worker** (`app/sw.js`): cache `twopassword-web-v4` and cache-first storage for all application files
  including `core.js`, `clipboard-policy.js`, `i18n.js`, `wordlist.js` and the ten `flags/*.svg` flags, and deletion of old caches on activation. It works only on HTTPS or
  localhost (on `file://` the application still works without caching).
- **Installation**: `web.js` shows an «Install app» button when the `beforeinstallprompt` event fires in Chrome/Edge.
- **Appearance**: The interface supports light, dark, and system (`prefers-color-scheme`) with settings saved in
  `localStorage` under the key `twoPasswordSettings`. The web version copies through the Clipboard API (with a legacy fallback);
  its 60-second auto-clear reads the clipboard first and writes an empty string only when the browser allows `readText()` and
  the clipboard still matches the copied item. If verification is unavailable or denied, the clipboard is left untouched and
  the interface says so.

## Deploying to GitHub Pages

1. Push the project to a GitHub repository and replace `owner`/`repo` in `electron-builder.yml` with its real details.
2. From Settings ← Pages, choose **Source: GitHub Actions**.
3. On pushing to `main` (or manually dispatching the main workflow from `main`), `.github/workflows/build.yml` will:
   download all build outputs, run `scripts/assemble-site.mjs --out _site`, sign `SHA256SUMS.txt`
   with GPG if the secret exists, then deploy `_site` via `actions/deploy-pages`. Pull requests run
   `.github/workflows/ci.yml`; `v*` tags run `.github/workflows/release.yml`; macOS builds run through
   the manual `.github/workflows/macos.yml` workflow.

## Website tests

`npm test` runs `tests/site.test.mjs`, which verifies:

- That `src/` matches the `website/app/` copy (including `clipboard-policy.js` and `flags/`) and that `app/index.html` matches the `sync-web` output.
- That the manifest, icons, and screenshots are valid with their actual dimensions (PNG header) and that every file exists in `APP_SHELL`.
- That `download.html` is the output of `make-download-page` from `index.html` and that the `2 Password.exe` link exists
  and there is no link to `2 Password Setup.exe`.
- That every local link and referenced asset exists (when download files are present locally).
- That `SHA256SUMS.txt`, `downloads.json`, and the checksum table on both pages match the files actually present.
- That `syncSizeLabels` refreshes every download size label (static HTML and the `PROFILES` script data) on both pages and is idempotent.
