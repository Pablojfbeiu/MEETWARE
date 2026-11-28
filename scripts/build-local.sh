#!/usr/bin/env bash
# Compila Meetware en una copia fuera de iCloud.
# El proyecto vive en ~/Documents (iCloud) y node_modules puede quedar "dataless":
# vite, tailwind y electron-builder se congelan leyendo archivos que no están en disco.
#
# Uso:
#   scripts/build-local.sh dist   recompila el renderer y reemplaza dist/ del proyecto
#   scripts/build-local.sh win    zip portable de Windows x64 en release/Meetware-<ver>-win-x64.zip
#
# MEETWARE_BUILD_DIR cambia la carpeta de trabajo (por defecto $TMPDIR/meetware-build).
set -euo pipefail

MODE="${1:-dist}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${MEETWARE_BUILD_DIR:-${TMPDIR:-/tmp}/meetware-build}"
VERSION="$(node -p "require('$ROOT/package.json').version")"
ELECTRON="$(node -p "require('$ROOT/package.json').devDependencies.electron")"

echo "▶ Copiando fuentes a $WORK"
mkdir -p "$WORK"
rsync -a --delete "$ROOT/electron" "$ROOT/src" "$ROOT/public" "$WORK/"
rsync -a "$ROOT/index.html" "$ROOT/tabla.html" "$ROOT/package.json" "$ROOT/package-lock.json" \
  "$ROOT/vite.config.js" "$ROOT/postcss.config.js" "$ROOT/tailwind.config.js" "$WORK/"

cd "$WORK"
LOCK_SUM="$(shasum package-lock.json | cut -d' ' -f1)"
if [ ! -d node_modules ] || [ "$(cat .lock-sum 2>/dev/null)" != "$LOCK_SUM" ]; then
  echo "▶ Instalando dependencias (npm ci --ignore-scripts)"
  npm ci --ignore-scripts --no-audit --no-fund
  echo "$LOCK_SUM" > .lock-sum
fi

echo "▶ vite build"
npx vite build

case "$MODE" in
  dist)
    rsync -a --delete "$WORK/dist/" "$ROOT/dist/"
    echo "✓ dist/ actualizado (v$VERSION)"
    ;;

  win)
    echo "▶ better-sqlite3 precompilado para Windows x64 (Electron $ELECTRON)"
    (cd node_modules/better-sqlite3 && npx prebuild-install --runtime electron --target "$ELECTRON" --arch x64 --platform win32)

    echo "▶ electron-builder --win zip --x64"
    rm -rf release
    npx electron-builder --win zip --x64 -c.npmRebuild=false -c.win.signAndEditExecutable=false

    NODE_BIN="release/win-unpacked/resources/app.asar.unpacked/node_modules/better-sqlite3/build/Release/better_sqlite3.node"
    if ! file "$NODE_BIN" | grep -q "MS Windows"; then
      echo "✗ $NODE_BIN no es un binario de Windows (¿falta asarUnpack o falló prebuild-install?)" >&2
      exit 1
    fi

    STAGE="$WORK/stage"
    rm -rf "$STAGE"
    mkdir -p "$STAGE/Meetware-$VERSION"
    rsync -a release/win-unpacked/ "$STAGE/Meetware-$VERSION/"
    sed "s/{{VERSION}}/$VERSION/g; s/\$/$(printf '\r')/" "$ROOT/scripts/win/LEEME.txt" > "$STAGE/Meetware-$VERSION/LEEME.txt"

    OUT="$ROOT/release/Meetware-$VERSION-win-x64.zip"
    mkdir -p "$ROOT/release"
    rm -f "$OUT"
    (cd "$STAGE" && zip -r -X -q "$OUT" "Meetware-$VERSION")
    echo "✓ $OUT ($(du -h "$OUT" | cut -f1))"
    ;;

  *)
    echo "Uso: $0 dist|win" >&2
    exit 2
    ;;
esac
