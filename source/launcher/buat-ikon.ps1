# Membuat ikon Apsersa (server\Apsersa.ico): kotak lime, huruf "A" hitam dengan garis tengah abu.
# Dipanggil otomatis oleh buat-shortcut.ps1 bila file ikon belum ada.
param([string]$Out = (Join-Path $PSScriptRoot 'Apsersa.ico'))
Add-Type -AssemblyName System.Drawing
$sizes = 256, 128, 64, 48, 32, 24, 16
$pngs = @()
foreach ($s in $sizes) {
  $bmp = New-Object System.Drawing.Bitmap $s, $s
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'
  $g.Clear([System.Drawing.Color]::Transparent)
  $k = $s / 32.0
  $r = 8 * $k; $d = 2 * $r; $e = 0.01
  $tile = New-Object System.Drawing.Drawing2D.GraphicsPath
  $tile.AddArc(0, 0, $d, $d, 180, 90); $tile.AddArc($s - $d - $e, 0, $d, $d, 270, 90)
  $tile.AddArc($s - $d - $e, $s - $d - $e, $d, $d, 0, 90); $tile.AddArc(0, $s - $d - $e, $d, $d, 90, 90); $tile.CloseFigure()
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush ([System.Drawing.PointF]::new(0, 0)), ([System.Drawing.PointF]::new($s, $s)), ([System.Drawing.Color]::FromArgb(255, 214, 255, 99)), ([System.Drawing.Color]::FromArgb(255, 186, 240, 28))
  $g.FillPath($bg, $tile)
  $w = [Math]::Max(1.6, 4.2 * $k)
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 10, 10, 10)), $w
  $pen.StartCap = 'Round'; $pen.EndCap = 'Round'; $pen.LineJoin = 'Round'
  $g.DrawLines($pen, [System.Drawing.PointF[]]@([System.Drawing.PointF]::new(8.5 * $k, 24 * $k), [System.Drawing.PointF]::new(16 * $k, 7.5 * $k), [System.Drawing.PointF]::new(23.5 * $k, 24 * $k)))
  $rose = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 111, 119, 128)), $w
  $rose.StartCap = 'Round'; $rose.EndCap = 'Round'
  $g.DrawLine($rose, 11.8 * $k, 18.5 * $k, 20.2 * $k, 18.5 * $k)
  $g.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  $pngs += ,@($s, $ms.ToArray())
}
# Kontainer ICO dengan entri PNG
$fs = [System.IO.File]::Create($Out)
$bw = New-Object System.IO.BinaryWriter $fs
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$pngs.Count)
$offset = 6 + 16 * $pngs.Count
foreach ($p in $pngs) {
  $dim = if ($p[0] -ge 256) { 0 } else { $p[0] }
  $bw.Write([byte]$dim); $bw.Write([byte]$dim); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([UInt16]1); $bw.Write([UInt16]32); $bw.Write([UInt32]$p[1].Length); $bw.Write([UInt32]$offset)
  $offset += $p[1].Length
}
foreach ($p in $pngs) { $bw.Write($p[1]) }
$bw.Close()
Write-Host "  Ikon dibuat: $Out"
