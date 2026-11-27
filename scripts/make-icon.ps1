# Generates assets/app.ico (multi-size) and src/favicon.png from code, so the
# icon is reproducible and needs no design tool.   powershell -File scripts\make-icon.ps1
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot

function New-IconBitmap([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'
    $g.Clear([System.Drawing.Color]::Transparent)
    $s = $size / 256.0
    function Rect($x, $y, $w, $h) { New-Object System.Drawing.RectangleF ($x * $s), ($y * $s), ($w * $s), ($h * $s) }
    function RoundPath($r, [single]$rad) {
        $p = New-Object System.Drawing.Drawing2D.GraphicsPath
        $d = [single]($rad * 2 * $s)
        $p.AddArc($r.X, $r.Y, $d, $d, 180, 90); $p.AddArc($r.Right - $d, $r.Y, $d, $d, 270, 90)
        $p.AddArc($r.Right - $d, $r.Bottom - $d, $d, $d, 0, 90); $p.AddArc($r.X, $r.Bottom - $d, $d, $d, 90, 90)
        $p.CloseFigure(); $p
    }
    # Tile background: blue gradient (matches the app accent #1f5fd6)
    $tile = Rect 8 8 240 240
    $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush $tile, ([System.Drawing.Color]::FromArgb(255, 74, 134, 245)), ([System.Drawing.Color]::FromArgb(255, 24, 70, 178)), 60
    $g.FillPath($bg, (RoundPath $tile 56))

    # Two document panes
    $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(250, 255, 255, 255))
    $g.FillPath($white, (RoundPath (Rect 34 56 90 144) 14))
    $g.FillPath($white, (RoundPath (Rect 132 56 90 144) 14))

    # Diff lines: neutral grey, one red (removed) on the left, one green (added) on the right
    $grey  = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 176, 188, 208))
    $red   = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 214, 56, 66))
    $green = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 30, 150, 66))
    $ys = 78, 106, 134, 162
    for ($i = 0; $i -lt 4; $i++) {
        $y = $ys[$i]
        $lb = $grey; $rb = $grey
        if ($i -eq 1) { $lb = $red; $rb = $green }
        $g.FillPath($lb, (RoundPath (Rect 46 $y 66 14) 7))
        $g.FillPath($rb, (RoundPath (Rect 144 $y 66 14) 7))
    }
    $g.Dispose(); $bmp
}

$sizes = 16, 24, 32, 48, 64, 128, 256
$pngs = foreach ($sz in $sizes) {
    $b = New-IconBitmap $sz
    $ms = New-Object System.IO.MemoryStream
    $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    if ($sz -eq 64) { $b.Save((Join-Path $root 'src\favicon.png'), [System.Drawing.Imaging.ImageFormat]::Png) }
    $b.Dispose()
    , $ms.ToArray()
}

# ICO container with PNG-compressed entries (supported since Windows Vista)
$out = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $out
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
    $sz = $sizes[$i]; $dim = if ($sz -ge 256) { 0 } else { $sz }
    $w.Write([byte]$dim); $w.Write([byte]$dim); $w.Write([byte]0); $w.Write([byte]0)
    $w.Write([uint16]1); $w.Write([uint16]32)
    $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$offset)
    $offset += $pngs[$i].Length
}
foreach ($p in $pngs) { $w.Write($p) }
$w.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $root 'assets\app.ico'), $out.ToArray())
# Large preview for the README / for checking the design by eye
$b = New-IconBitmap 256; $b.Save((Join-Path $root 'assets\icon-256.png'), [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
Write-Host "Wrote assets\app.ico, assets\icon-256.png, src\favicon.png"
