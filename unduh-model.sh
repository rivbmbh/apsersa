#!/usr/bin/env sh
# Apsersa - unduh model AI "Hapus Background" (RMBG-1.4, ± 168 MB) untuk macOS / Linux.
# Model tidak disimpan di repo GitHub karena melebihi batas 100 MB per file.
set -e
cd "$(dirname "$0")"
URL="https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model.onnx"
SHA256="8cafcf770b06757c4eaced21b1a88e57fd2b66de01b8045f35f01535ba742e0f"
DEST="app/models/rmbg-1.4.onnx"

sum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

if [ -f "$DEST" ] && [ "$(sum "$DEST")" = "$SHA256" ]; then
  echo "Model sudah terpasang dan valid."; exit 0
fi
mkdir -p app/models
echo "Mengunduh model RMBG-1.4 (± 168 MB)..."
if command -v curl >/dev/null 2>&1; then
  curl -L --fail --retry 3 -C - -o "$DEST.part" "$URL"
elif command -v wget >/dev/null 2>&1; then
  wget -c -O "$DEST.part" "$URL"
else
  echo "Butuh curl atau wget."; exit 1
fi
echo "Memeriksa keaslian file (SHA-256)..."
if [ "$(sum "$DEST.part")" != "$SHA256" ]; then
  rm -f "$DEST.part"; echo "File rusak / tidak cocok. Jalankan lagi."; exit 1
fi
mv "$DEST.part" "$DEST"
echo "Selesai. Model tersimpan di $DEST"
