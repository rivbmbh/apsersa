#!/usr/bin/env sh
# Apsersa - peluncur macOS / Linux
cd "$(dirname "$0")"
if command -v node >/dev/null 2>&1; then
  exec node server/server.mjs
elif command -v python3 >/dev/null 2>&1; then
  exec python3 server/server.py
else
  echo "Butuh Node.js (https://nodejs.org) atau Python 3 untuk menjalankan server lokal."
  exit 1
fi
