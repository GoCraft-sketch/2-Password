# Security Policy

## Supported versions

| Version | Supported         |
| ------- | ----------------- |
| 1.2.x   | ✅ Security fixes |
| < 1.2.0 | ❌ Not supported  |

The **Legacy** build for Windows 7 / 8 / 8.1 ran on Electron 22, which is end-of-life and receives no security
updates. It has been retired: it is no longer built, published, or offered for download in new releases, and it is
outside security support. Historical `v1.2.0` release assets remain for reference only; upgrade to Windows 10/11 or
use the web app.

## Reporting a vulnerability

Please **do not** report security issues in public issues, discussions, or pull requests.

Use GitHub **Private Vulnerability Reporting**:

1. Open the repository's **Security** tab: <https://github.com/GoCraft-sketch/2-Password/security>
2. Click **Report a vulnerability** and fill in the advisory form.

Please include:

- the affected version, commit, or release tag;
- the component (desktop app, web PWA, landing pages, build/release scripts, or CI workflow);
- the impact and a clear reproduction (proof of concept or steps);
- any suggested fix or mitigation.

Never include real passwords, passphrases, tokens, private keys, or personal data in a report.

Reports are reviewed on a best-effort basis by the maintainer. No bug bounty or paid support is offered.

## Scope

In scope:

- **Desktop application** (`main.js`, `preload.js`, `settings-store.js`, `src/`): Electron main process, preload
  bridge, renderer, generation core, i18n, and settings storage.
- **Web app / PWA** (`website/app/`): generated shell, service worker, manifest, and shared core files.
- **Landing pages** (`website/index.html`, `website/download.html`) and the download/checksum pipeline
  (`scripts/assemble-site.mjs`, `scripts/checksums.mjs`, `scripts/make-download-page.mjs`).
- **Build and release automation** (`.github/workflows/`, `electron-builder*.yml`, `scripts/`).

Out of scope:

- Known limitations documented in the README: the absence of commercial code-signing certificates for
  installers/packages, and historical `v1.2.0` Legacy assets (retired Electron 22 runtime, unsupported, no security updates).
- Vulnerabilities that require an attacker to already control the user's device, browser profile, or OS account.
- Reports about third-party dependencies with no practical impact path in this project (still welcome, but they may
  be redirected upstream).

## Security model (summary)

- The desktop app is fully offline: no accounts, ads, telemetry, or network requests; the renderer runs with
  `contextIsolation`, `sandbox`, `nodeIntegration: false`, `webviewTag: false`, `nodeIntegrationInWorker: false`,
  `nodeIntegrationInSubFrames: false`, `navigateOnDragDrop: false`, `safeDialogs: true`, `enableWebSQL: false`,
  a strict Content Security Policy, and a narrow validated IPC surface. Main-frame and sub-frame navigation,
  redirects, popups, and webviews are denied; session and device permissions are denied; only local `file://`,
  `devtools://`, and `data:` requests are allowed.
- Packaged builds disable DevTools and inspector shortcuts, ignore `--dev`, and strip Chromium remote-debugging
  switches. Electron fuses disable `runAsNode`, `NODE_OPTIONS`, and `--inspect`, enable cookie encryption, load the
  app only from `app.asar`, and enable embedded ASAR integrity validation. `grantFileProtocolExtraPrivileges` remains
  enabled because the UI is still served from `file://` (custom protocol migration is a follow-up); any resulting
  limitation is documented rather than overclaimed.
- Generated passwords and passphrases are never written to disk. Only preferences are stored in
  `userData/settings.json` through `SettingsStore`, which validates and sanitizes values, drops unknown keys,
  resists prototype-pollution payloads, caps the file at 64 KB, returns defensive copies, and writes atomically via
  an exclusively created random-suffix temp file with owner-only permissions on POSIX.
- Updates are manual only, reject prereleases and downgrades, and are disabled in development and unpackaged builds.
- CI dependencies are checked with `npm audit --audit-level=high` (production and development), pull-request
  Dependency Review at high severity, Dependabot, CodeQL, ESLint, and deterministic property/fuzz tests; every
  external GitHub Action is pinned to a full commit SHA and checkouts disable credential persistence.
- The web app is a static PWA that only loads its own files; it makes no third-party requests.
- Downloads are verified with SHA-256 checksums published in the landing page checksum table and in the
  `SHA256SUMS.txt` attached to each GitHub Release. CI builds also publish Sigstore build provenance attestations.
- Clipboard auto-clear is verified and best-effort: the clipboard is cleared only when it still holds the copied
  item, and content copied later by the user from another app is not cleared. Reading and clearing are separate
  platform calls, so a very small race remains if another program writes between them; in the PWA, verification
  depends on browser clipboard-read permission.

## Related

- Account-level security posture and manual verification checklist:
  <https://github.com/GoCraft-sketch/GoCraft-sketch/blob/main/SECURITY.md>
- Releases and checksums: <https://github.com/GoCraft-sketch/2-Password/releases>
