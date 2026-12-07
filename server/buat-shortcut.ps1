# Membuat shortcut "Apsersa" (dengan ikon) di Desktop dan Start Menu.
$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$target = Join-Path $root 'Mulai-Windows.bat'
$icon = Join-Path $PSScriptRoot 'Apsersa.ico'
if (-not (Test-Path -LiteralPath $icon)) { & (Join-Path $PSScriptRoot 'buat-ikon.ps1') -Out $icon }
# Ikon versi lama tidak dipakai lagi
$oldIcon = Join-Path $PSScriptRoot 'StudioLokal.ico'
if (Test-Path -LiteralPath $oldIcon) { Remove-Item -LiteralPath $oldIcon }
$shell = New-Object -ComObject WScript.Shell
$places = @(
  [Environment]::GetFolderPath('Desktop'),
  (Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs')
)
foreach ($dir in $places) {
  # Hapus shortcut versi lama (nama sebelumnya: "Studio Lokal")
  $old = Join-Path $dir 'Studio Lokal.lnk'
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old }

  $path = Join-Path $dir 'Apsersa.lnk'
  $lnk = $shell.CreateShortcut($path)
  $lnk.TargetPath = $target
  $lnk.WorkingDirectory = $root
  $lnk.IconLocation = "$icon,0"
  $lnk.WindowStyle = 7   # jendela server diminimalkan
  $lnk.Description = 'Apsersa (Aplikasi Serba Bisa) - hapus background, kompres video, konversi gambar (offline)'
  $lnk.Save()
  Write-Host "  Shortcut dibuat: $path"
}
Write-Host ''
Write-Host '  Selesai. Buka Apsersa dari ikon di Desktop atau cari "Apsersa" di Start Menu.'
Write-Host '  Jika folder ini dipindahkan, jalankan Buat-Shortcut.bat lagi.'
