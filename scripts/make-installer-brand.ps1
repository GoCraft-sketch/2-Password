<#
.SYNOPSIS
    Creates NSIS installer branding assets (icons + wizard images + page header).
.DESCRIPTION
    Uses the app logo in assets/icon-256.png and assets/icon.ico and produces:
      - assets/installerIcon.ico / assets/uninstallerIcon.ico / assets/installerHeaderIcon.ico
      - assets/installerSidebar.bmp   (164x314) - wizard sidebar on the finish page
      - assets/uninstallerSidebar.bmp (164x314) - uninstaller wizard sidebar
      - assets/installerHeader.bmp    (150x57)  - app logo at the top of installer pages
    electron-builder then reads them (nsis section in electron-builder.yml).
#>
param(
    [string]$AssetsDirectory = (Join-Path $PSScriptRoot "..\assets")
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

$AssetsDirectory = [System.IO.Path]::GetFullPath($AssetsDirectory)
$iconPngPath = Join-Path $AssetsDirectory "icon-256.png"
$iconIcoPath = Join-Path $AssetsDirectory "icon.ico"
if (-not (Test-Path $iconPngPath)) { throw "Missing $iconPngPath" }
if (-not (Test-Path $iconIcoPath)) { throw "Missing $iconIcoPath" }

function New-RoundedRectanglePath {
    param([single]$X, [single]$Y, [single]$Width, [single]$Height, [single]$Radius)
    $d = $Radius * 2
    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $path.AddArc($X, $Y, $d, $d, 180, 90)
    $path.AddArc($X + $Width - $d, $Y, $d, $d, 270, 90)
    $path.AddArc($X + $Width - $d, $Y + $Height - $d, $d, $d, 0, 90)
    $path.AddArc($X, $Y + $Height - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function Get-BrandFont {
    param([single]$Size, [System.Drawing.FontStyle]$Style = [System.Drawing.FontStyle]::Regular)
    foreach ($name in @("Segoe UI", "Tahoma", "Arial")) {
        try {
            $family = [System.Drawing.FontFamily]::new($name)
            if ($family.IsStyleAvailable($Style)) {
                $font = [System.Drawing.Font]::new($family, $Size, $Style, [System.Drawing.GraphicsUnit]::Pixel)
                return $font
            }
        } catch { }
    }
    return [System.Drawing.Font]::new([System.Drawing.FontFamily]::GenericSansSerif, $Size, $Style, [System.Drawing.GraphicsUnit]::Pixel)
}

function New-Canvas {
    param([int]$Width, [int]$Height)
    $bmp = [System.Drawing.Bitmap]::new($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    return @{ Bitmap = $bmp; Graphics = $g }
}

function Draw-Logo {
    param(
        [System.Drawing.Graphics]$Graphics,
        [System.Drawing.Image]$Logo,
        [single]$X,
        [single]$Y,
        [single]$Size,
        [int]$GlowAlpha = 0
    )
    if ($GlowAlpha -gt 0) {
        $pad = [single]($Size * 0.1)
        $glowPath = New-RoundedRectanglePath -X ($X - $pad) -Y ($Y - $pad) -Width ($Size + 2 * $pad) -Height ($Size + 2 * $pad) -Radius ([single]($Size * 0.26))
        $glowBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb($GlowAlpha, 255, 255, 255))
        $Graphics.FillPath($glowBrush, $glowPath)
        $glowBrush.Dispose(); $glowPath.Dispose()
    }
    $Graphics.DrawImage($Logo, [System.Drawing.RectangleF]::new($X, $Y, $Size, $Size))
}

function New-Sidebar {
    param([System.Drawing.Image]$Logo, [string]$OutPath, [string]$Tagline)

    $w = 164; $h = 314
    $canvas = New-Canvas -Width $w -Height $h
    $g = $canvas.Graphics

    # Navy gradient background
    $rect = [System.Drawing.RectangleF]::new(0, 0, $w, $h)
    $bg = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        $rect,
        [System.Drawing.Color]::FromArgb(255, 20, 39, 82),
        [System.Drawing.Color]::FromArgb(255, 8, 16, 34),
        62.0
    )
    $g.FillRectangle($bg, $rect)
    $bg.Dispose()

    # Decorative light circles
    $circle1 = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(46, 47, 107, 255))
    $g.FillEllipse($circle1, 76, -58, 150, 150)
    $circle1.Dispose()
    $circle2 = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(30, 76, 141, 255))
    $g.FillEllipse($circle2, -62, 214, 140, 140)
    $circle2.Dispose()

    # Logo in the upper center
    $logoSize = 92
    $logoX = [single](($w - $logoSize) / 2)
    $logoY = 46
    Draw-Logo -Graphics $g -Logo $Logo -X $logoX -Y $logoY -Size $logoSize -GlowAlpha 22

    # Small accent line under the logo
    $accent = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(210, 125, 170, 255))
    $g.FillRectangle($accent, ($w / 2) - 16, 164, 32, 3)
    $accent.Dispose()

    # App name
    $titleFont = Get-BrandFont -Size 21 -Style ([System.Drawing.FontStyle]::Bold)
    $fmt = [System.Drawing.StringFormat]::new()
    $fmt.Alignment = [System.Drawing.StringAlignment]::Center
    $white = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
    $g.DrawString("2 Password", $titleFont, $white, [System.Drawing.PointF]::new($w / 2, 176), $fmt)
    $white.Dispose(); $fmt.Dispose(); $titleFont.Dispose()

    # Tagline below the name
    $tagFont = Get-BrandFont -Size 12 -Style ([System.Drawing.FontStyle]::Regular)
    $tagRect = [System.Drawing.Rectangle]::new(6, 206, $w - 12, 24)
    $tagColor = [System.Drawing.Color]::FromArgb(255, 189, 210, 255)
    [System.Windows.Forms.TextRenderer]::DrawText(
        $g, $Tagline, $tagFont, $tagRect, $tagColor,
        ([System.Windows.Forms.TextFormatFlags]::HorizontalCenter -bor
         [System.Windows.Forms.TextFormatFlags]::VerticalCenter -bor
         [System.Windows.Forms.TextFormatFlags]::NoPadding -bor
         [System.Windows.Forms.TextFormatFlags]::SingleLine)
    )
    $tagFont.Dispose()

    # Three decorative bottom dots
    $dotColors = @(
        [System.Drawing.Color]::FromArgb(255, 47, 107, 255),
        [System.Drawing.Color]::FromArgb(255, 125, 170, 255),
        [System.Drawing.Color]::FromArgb(150, 255, 255, 255)
    )
    for ($i = 0; $i -lt 3; $i++) {
        $brush = [System.Drawing.SolidBrush]::new($dotColors[$i])
        $g.FillEllipse($brush, ($w / 2) - 19 + ($i * 14), 284, 6, 6)
        $brush.Dispose()
    }

    $g.Dispose()
    $canvas.Bitmap.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Bmp)
    $canvas.Bitmap.Dispose()
}

function New-Header {
    param([System.Drawing.Image]$Logo, [string]$OutPath)

    $w = 150; $h = 57
    $canvas = New-Canvas -Width $w -Height $h
    $g = $canvas.Graphics
    $g.Clear([System.Drawing.Color]::White)

    $logoSize = 36
    $logoX = 8; $logoY = 10
    Draw-Logo -Graphics $g -Logo $Logo -X $logoX -Y $logoY -Size $logoSize

    # App name next to the logo, with a clear font matching the header height (57px)
    $titleFont = Get-BrandFont -Size 14 -Style ([System.Drawing.FontStyle]::Bold)
    $titleRect = [System.Drawing.Rectangle]::new(46, 0, 100, $h)
    $navy = [System.Drawing.Color]::FromArgb(255, 22, 52, 96)
    [System.Windows.Forms.TextRenderer]::DrawText(
        $g, "2 Password", $titleFont, $titleRect, $navy,
        ([System.Windows.Forms.TextFormatFlags]::Left -bor
         [System.Windows.Forms.TextFormatFlags]::VerticalCenter -bor
         [System.Windows.Forms.TextFormatFlags]::NoPadding -bor
         [System.Windows.Forms.TextFormatFlags]::SingleLine)
    )
    $titleFont.Dispose()

    $g.Dispose()
    $canvas.Bitmap.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Bmp)
    $canvas.Bitmap.Dispose()
}

# ===== Icons: copy the app icon itself into installer resources =====
foreach ($name in @("installerIcon.ico", "uninstallerIcon.ico", "installerHeaderIcon.ico")) {
    Copy-Item $iconIcoPath (Join-Path $AssetsDirectory $name) -Force
}

# ===== Wizard and header images =====
$logo = [System.Drawing.Image]::FromFile($iconPngPath)
try {
    $sidebarPath = Join-Path $AssetsDirectory "installerSidebar.bmp"
    $uninstallerSidebarPath = Join-Path $AssetsDirectory "uninstallerSidebar.bmp"
    $headerPath = Join-Path $AssetsDirectory "installerHeader.bmp"

    New-Sidebar -Logo $logo -OutPath $sidebarPath -Tagline "Password Generator"
    Copy-Item $sidebarPath $uninstallerSidebarPath -Force
    New-Header -Logo $logo -OutPath $headerPath
} finally {
    $logo.Dispose()
}

Write-Host "Created installer branding assets in $AssetsDirectory"
