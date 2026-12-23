#!/usr/bin/env bash
# ============================================================
#  Build Linux packages inside WSL (Kali / Ubuntu / Debian ...)
#  Usage:      bash scripts/build-linux-wsl.sh [electron-builder targets...]
#  Examples:   bash scripts/build-linux-wsl.sh
#              bash scripts/build-linux-wsl.sh AppImage deb rpm pacman tar.gz
#              bash scripts/build-linux-wsl.sh --config electron-builder.flatpak.yml flatpak
#  Output:     <project>/dist-linux/  (plus the Flatpak if built)
# ============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
WORK="${HOME}/build/2password"

# Do not inherit Windows PATH entries (they can break Linux node/npm detection).
export PATH="${HOME}/tools/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

# rpmbuild is available outside PATH in the local rpm root (no sudo needed).
if [ -x "${HOME}/rpmroot/usr/bin/rpmbuild" ]; then
    export PATH="${HOME}/rpmroot/usr/bin:${PATH}"
    export LD_LIBRARY_PATH="${HOME}/rpmroot/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:${LD_LIBRARY_PATH}}"
    export RPM_CONFIGDIR="${HOME}/rpmroot/usr/lib/rpm"
fi

export CSC_IDENTITY_AUTO_DISCOVERY=false
export ELECTRON_BUILDER_CACHE="${HOME}/.cache/electron-builder"

if ! command -v node >/dev/null 2>&1; then
    echo "Node.js was not found in ${HOME}/tools/node/bin" >&2
    echo "Install it with:" >&2
    echo "  mkdir -p \"\$HOME/tools\" && cd \"\$HOME/tools\" && curl -fsSLO https://nodejs.org/dist/v22.14.0/node-v22.14.0-linux-x64.tar.xz && tar -xf node-v22.14.0-linux-x64.tar.xz && mv node-v22.14.0-linux-x64 node" >&2
    exit 1
fi

echo "==> Node $(node -v) / npm $(npm -v)"

# Parse optional --config <file> argument.
CONFIG_ARGS=()
if [ "${1:-}" = "--config" ]; then
    CONFIG_ARGS=(--config "$2")
    shift 2
fi

rm -rf "${WORK}"
mkdir -p "${WORK}"
cd "${WORK}"

# Copy the files required by electron-builder (node_modules are reinstalled from the lockfile).
cp "${SRC}/main.js" "${SRC}/preload.js" "${SRC}/settings-store.js" "${SRC}/package.json" \
   "${SRC}/package-lock.json" "${SRC}/electron-builder.yml" "${SRC}/LICENSE" .
for cfg in "${SRC}"/electron-builder.*.yml; do
    cp "${cfg}" .
done
cp -r "${SRC}/src" "${SRC}/assets" .

echo "==> npm ci"
npm ci --no-audit --no-fund

TARGETS=("$@")
if [ ${#TARGETS[@]} -eq 0 ]; then
    TARGETS=(AppImage deb rpm pacman tar.gz)
fi

echo "==> electron-builder ${CONFIG_ARGS[*]} --linux ${TARGETS[*]}"
set +e
if [ ${#CONFIG_ARGS[@]} -gt 0 ]; then
    npx electron-builder "${CONFIG_ARGS[@]}" --linux "${TARGETS[@]}" --publish never
else
    npx electron-builder --linux "${TARGETS[@]}" --publish never
fi
BUILD_STATUS=$?
set -e

mkdir -p "${SRC}/dist-linux"
shopt -s nullglob
for file in dist/*.AppImage dist/*.deb dist/*.rpm dist/*.pkg.tar.* dist/*.tar.gz dist/*.flatpak; do
    cp "${file}" "${SRC}/dist-linux/"
done
shopt -u nullglob

echo "==> Done: ${SRC}/dist-linux"
ls -lh "${SRC}/dist-linux" || true
exit "${BUILD_STATUS}"
