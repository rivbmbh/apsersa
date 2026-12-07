# Apsersa - server cadangan untuk Windows tanpa Node.js (PowerShell 5.1+, tanpa instalasi apa pun).
$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\app'))
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.mjs'='text/javascript; charset=utf-8';
  '.css'='text/css; charset=utf-8'; '.json'='application/json'; '.wasm'='application/wasm'; '.onnx'='application/octet-stream';
  '.svg'='image/svg+xml'; '.png'='image/png'; '.jpg'='image/jpeg'; '.webp'='image/webp'; '.avif'='image/avif' }

$listener = $null
foreach ($port in 5177..5196) {
  # Already running (e.g. the icon was clicked twice)? Just open the browser.
  try {
    $html = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://localhost:$port/").Content
    if ($html -like '*<title>Apsersa</title>*') {
      Write-Host "  Apsersa sudah berjalan di http://localhost:$port/ - membuka browser."
      Start-Process "http://localhost:$port/"; exit 0
    }
  } catch { }
  try {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://localhost:$port/")
    $l.Start(); $listener = $l; break
  } catch { }
}
if (-not $listener) { Write-Host 'Tidak ada port kosong.'; exit 1 }
$url = $listener.Prefixes | Select-Object -First 1
Write-Host ""
Write-Host "  Apsersa berjalan di  $url"
Write-Host "  Biarkan jendela ini terbuka selama dipakai. Tutup jendela untuk berhenti."
Write-Host ""
Start-Process $url

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $req = $ctx.Request; $res = $ctx.Response
  try {
    $path = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath)
    if ($path.EndsWith('/')) { $path += 'index.html' }
    $file = [System.IO.Path]::GetFullPath((Join-Path $root ($path.TrimStart('/') -replace '/', '\')))
    $res.Headers.Add('Cross-Origin-Opener-Policy', 'same-origin')
    $res.Headers.Add('Cross-Origin-Embedder-Policy', 'require-corp')
    $res.Headers.Add('Cross-Origin-Resource-Policy', 'same-origin')
    if (-not $file.StartsWith($root) -or -not (Test-Path -LiteralPath $file -PathType Leaf)) {
      $res.StatusCode = 404
    } else {
      $ext = [System.IO.Path]::GetExtension($file).ToLower()
      $res.ContentType = if ($types.ContainsKey($ext)) { $types[$ext] } else { 'application/octet-stream' }
      $fs = [System.IO.File]::OpenRead($file)
      $res.ContentLength64 = $fs.Length
      try { if ($req.HttpMethod -ne 'HEAD') { $fs.CopyTo($res.OutputStream) } } finally { $fs.Dispose() }
    }
  } catch { try { $res.StatusCode = 500 } catch { } }
  try { $res.OutputStream.Close() } catch { }
}
