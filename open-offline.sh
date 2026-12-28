#!/usr/bin/env bash
# SVGA Converter - offline launcher (Linux / macOS). Double-click or run: ./open-offline.sh
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js was not found."
  echo "Install Node.js LTS once, then run this file again."
  read -r -p "Press Enter to close..." _ || true
  exit 1
fi

if [ ! -f dist/index.html ]; then
  echo "First-time build not found - building the app now. This may take a few minutes..."
  if [ -d node_modules ]; then
    npm run build || { read -r -p "Build failed. Press Enter to close..." _ || true; exit 1; }
  else
    echo "node_modules is missing. Run these two commands once first:"
    echo "  npm install"
    echo "  npm run build"
    read -r -p "Press Enter to close..." _ || true
    exit 1
  fi
fi

(
  sleep 2
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open http://localhost:30001/
  elif command -v open >/dev/null 2>&1; then
    open http://localhost:30001/
  fi
) &

exec node server-offline.cjs
