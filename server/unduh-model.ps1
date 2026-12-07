# Mengunduh model AI RMBG-1.4 (± 168 MB) untuk fitur "Hapus Background".
# Model tidak disimpan di repo GitHub karena melebihi batas 100 MB per file.
$ErrorActionPreference = 'Stop'
$root   = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$dir    = Join-Path $root 'app\models'
$dest   = Join-Path $dir 'rmbg-1.4.onnx'
$part   = "$dest.part"
$url    = 'https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model.onnx'
$sha256 = '8CAFCF770B06757C4EACED21B1A88E57FD2B66DE01B8045F35F01535BA742E0F'

function Test-Model($path) { (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -eq $sha256 }

Write-Host ''
Write-Host '  Apsersa - unduh model AI "Hapus Background" (RMBG-1.4, +-168 MB)'
Write-Host ''
if ((Test-Path -LiteralPath $dest) -and (Test-Model $dest)) {
  Write-Host '  Model sudah terpasang dan valid. Tidak perlu diunduh lagi.'
  exit 0
}
New-Item -ItemType Directory -Force -Path $dir | Out-Null

$curl = Get-Command curl.exe -ErrorAction SilentlyContinue
if ($curl) {
  # curl bawaan Windows 10/11: progress bar & bisa melanjutkan unduhan yang terputus (-C -)
  & $curl.Source -L --fail --retry 3 -C - -o $part $url
  if ($LASTEXITCODE -ne 0) { throw "Unduhan gagal (curl kode $LASTEXITCODE). Periksa koneksi internet lalu jalankan lagi - unduhan akan dilanjutkan." }
} else {
  Write-Host '  Mengunduh... (tanpa indikator progres, mohon tunggu)'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  (New-Object Net.WebClient).DownloadFile($url, $part)
}

Write-Host ''
Write-Host '  Memeriksa keaslian file (SHA-256)...'
if (-not (Test-Model $part)) {
  Remove-Item -LiteralPath $part -Force
  throw 'File yang diunduh tidak cocok (rusak atau berbeda versi). Jalankan lagi untuk mengunduh ulang.'
}
Move-Item -LiteralPath $part -Destination $dest -Force
Write-Host "  Selesai. Model tersimpan di: $dest"
Write-Host '  Buka/muat ulang Apsersa untuk memakai fitur Hapus Background.'
