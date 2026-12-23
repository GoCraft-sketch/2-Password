<#
.SYNOPSIS
    Creates the application icon (assets/icon.ico + assets/icon.png) without any external tools.
.DESCRIPTION
    Draws a white padlock icon on a blue gradient background, then saves it as a multi-size ICO
    (16 to 256 pixels): uncompressed DIB frames for 16-128
    (Chromium browsers do not extract exe icons from PNG frames, so the generic icon appears
    while downloading and in the download history), a PNG frame for 256,
    plus a standalone PNG frame.
#>
param(
    [string]$OutputDirectory = (Join-Path $PSScriptRoot "..\assets")
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

function New-RoundedRectanglePath {
    param(
        [single]$X,
        [single]$Y,
        [single]$Width,
        [single]$Height,
        [single]$Radius
    )

    $diameter = $Radius * 2
    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
    $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
    $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
    $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
    $path.CloseFigure()
    return $path
}

function New-IconBitmap {
    param([int]$Size)

    $bitmap = [System.Drawing.Bitmap]::new(
        $Size,
        $Size,
        [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
    )
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $graphics.Clear([System.Drawing.Color]::Transparent)

    # Draw on a 256x256 reference canvas, then scale to the requested size.
    $scale = [single]($Size / 256.0)
    $graphics.ScaleTransform($scale, $scale)

    # ===== Background =====
    $backgroundPath = New-RoundedRectanglePath -X 12 -Y 12 -Width 232 -Height 232 -Radius 52
    $backgroundRect = [System.Drawing.RectangleF]::new(0, 0, 256, 256)
    $backgroundBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        $backgroundRect,
        [System.Drawing.Color]::FromArgb(255, 47, 107, 255),
        [System.Drawing.Color]::FromArgb(255, 22, 52, 96),
        60.0
    )
    $graphics.FillPath($backgroundBrush, $backgroundPath)

    # Subtle top sheen fading gradually so no hard edges appear
    $sheenPath = New-RoundedRectanglePath -X 15 -Y 15 -Width 226 -Height 226 -Radius 49
    $sheenRect = [System.Drawing.RectangleF]::new(0, 14, 256, 224)
    $sheenBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        $sheenRect,
        [System.Drawing.Color]::FromArgb(58, 255, 255, 255),
        [System.Drawing.Color]::FromArgb(0, 255, 255, 255),
        90.0
    )
    $graphics.FillPath($sheenBrush, $sheenPath)

    # Light inner border
    $borderPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(95, 147, 197, 253), 3.0)
    $graphics.DrawPath($borderPen, $backgroundPath)

    # ===== Padlock =====
    $white = [System.Drawing.Color]::FromArgb(255, 255, 255, 255)

    # Shackle
    $shacklePen = [System.Drawing.Pen]::new($white, 19.0)
    $shacklePen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $shacklePen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $shackleRect = [System.Drawing.RectangleF]::new(86, 48, 84, 92)
    $graphics.DrawArc($shacklePen, $shackleRect, 180, 180)
    $graphics.DrawLine($shacklePen, 86, 94, 86, 124)
    $graphics.DrawLine($shacklePen, 170, 94, 170, 124)

    # Soft shadow under the lock body
    $shadowPath = New-RoundedRectanglePath -X 64 -Y 116 -Width 128 -Height 96 -Radius 24
    $shadowBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(48, 10, 24, 56))
    $graphics.FillPath($shadowBrush, $shadowPath)

    # Lock body
    $bodyPath = New-RoundedRectanglePath -X 64 -Y 108 -Width 128 -Height 96 -Radius 24
    $bodyBrush = [System.Drawing.SolidBrush]::new($white)
    $graphics.FillPath($bodyBrush, $bodyPath)

    # Keyhole
    $keyholeBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 23, 53, 98))
    $graphics.FillEllipse($keyholeBrush, 115.5, 131.5, 25, 25)
    $keyholeSlot = [System.Drawing.PointF[]]@(
        [System.Drawing.PointF]::new(120.5, 151),
        [System.Drawing.PointF]::new(135.5, 151),
        [System.Drawing.PointF]::new(139.5, 177),
        [System.Drawing.PointF]::new(116.5, 177)
    )
    $graphics.FillPolygon($keyholeBrush, $keyholeSlot)

    # Dispose resources
    $keyholeBrush.Dispose()
    $bodyBrush.Dispose()
    $bodyPath.Dispose()
    $shadowBrush.Dispose()
    $shadowPath.Dispose()
    $shacklePen.Dispose()
    $borderPen.Dispose()
    $sheenBrush.Dispose()
    $sheenPath.Dispose()
    $backgroundBrush.Dispose()
    $backgroundPath.Dispose()
    $graphics.Dispose()

    return $bitmap
}

function ConvertTo-PngBytes {
    param([System.Drawing.Bitmap]$Bitmap)

    $stream = [System.IO.MemoryStream]::new()
    try {
        $Bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
        return ,$stream.ToArray()
    } finally {
        $stream.Dispose()
    }
}

function ConvertTo-IconDibBytes {
    param([System.Drawing.Bitmap]$Bitmap)

    $size = $Bitmap.Width
    if ($Bitmap.Height -ne $size) { throw "Icon frame must be square" }

    $rect = [System.Drawing.Rectangle]::new(0, 0, $size, $size)
    $data = $Bitmap.LockBits(
        $rect,
        [System.Drawing.Imaging.ImageLockMode]::ReadOnly,
        [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
    )
    try {
        $stride = $data.Stride
        $pixels = [byte[]]::new($stride * $size)
        [System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $pixels, 0, $pixels.Length)
    } finally {
        $Bitmap.UnlockBits($data)
    }

    $maskStride = [int]([Math]::Floor(($size + 31) / 32) * 4)
    $xorBytes = $size * $size * 4
    $andBytes = $maskStride * $size

    $stream = [System.IO.MemoryStream]::new()
    $writer = [System.IO.BinaryWriter]::new($stream)
    try {
        # BITMAPINFOHEADER (40 bytes) for an uncompressed 32bpp DIB frame
        $writer.Write([uint32]40)                 # biSize
        $writer.Write([int32]$size)               # biWidth
        $writer.Write([int32]($size * 2))         # biHeight = XOR + AND
        $writer.Write([uint16]1)                  # biPlanes
        $writer.Write([uint16]32)                 # biBitCount
        $writer.Write([uint32]0)                  # biCompression = BI_RGB
        $writer.Write([uint32]($xorBytes + $andBytes))
        $writer.Write([int32]0)                   # biXPelsPerMeter
        $writer.Write([int32]0)                   # biYPelsPerMeter
        $writer.Write([uint32]0)                  # biClrUsed
        $writer.Write([uint32]0)                  # biClrImportant

        # XOR pixels: bottom-up BGRA
        for ($y = $size - 1; $y -ge 0; $y--) {
            $row = $y * $stride
            for ($x = 0; $x -lt $size; $x++) {
                $i = $row + ($x * 4)
                $writer.Write([byte]$pixels[$i])       # B
                $writer.Write([byte]$pixels[$i + 1])   # G
                $writer.Write([byte]$pixels[$i + 2])   # R
                $writer.Write([byte]$pixels[$i + 3])   # A
            }
        }

        # AND mask: bottom-up 1bpp, bit 1 means fully transparent
        $maskRow = [byte[]]::new($maskStride)
        for ($y = $size - 1; $y -ge 0; $y--) {
            [Array]::Clear($maskRow, 0, $maskStride)
            $row = $y * $stride
            for ($x = 0; $x -lt $size; $x++) {
                if ($pixels[$row + ($x * 4) + 3] -eq 0) {
                    $byteIndex = [int][Math]::Floor($x / 8)
                    $maskRow[$byteIndex] = $maskRow[$byteIndex] -bor [byte](0x80 -shr ($x % 8))
                }
            }
            $writer.Write($maskRow, 0, $maskStride)
        }

        $writer.Flush()
        return ,$stream.ToArray()
    } finally {
        $writer.Dispose()
        $stream.Dispose()
    }
}

$OutputDirectory = [System.IO.Path]::GetFullPath($OutputDirectory)
[System.IO.Directory]::CreateDirectory($OutputDirectory) | Out-Null

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$frames = [System.Collections.Generic.List[object]]::new()

foreach ($size in $sizes) {
    $bitmap = New-IconBitmap -Size $size
    try {
        $pngBytes = ConvertTo-PngBytes -Bitmap $bitmap

        if ($size -eq 256) {
            # Size 256x256 is stored as PNG per the ICO convention.
            $frameData = $pngBytes
            $frameFormat = "PNG"
            $pngPath = Join-Path $OutputDirectory "icon-256.png"
            [System.IO.File]::WriteAllBytes($pngPath, $pngBytes)
        } else {
            # Smaller sizes are stored as uncompressed 32bpp DIB. Chromium browsers
            # (download history and bubble) ignore PNG frames when extracting the icon from
            # an exe and show the generic exe icon, while they recognize DIB frames.
            $frameData = ConvertTo-IconDibBytes -Bitmap $bitmap
            $frameFormat = "DIB"
        }

        $frames.Add([pscustomobject]@{ Size = $size; Data = $frameData; Format = $frameFormat })
    } finally {
        $bitmap.Dispose()
    }
}

# ===== Write the ICO file (header + directory + DIB frames for 16-128 and PNG for 256) =====
$icoPath = Join-Path $OutputDirectory "icon.ico"
$fileStream = [System.IO.File]::Create($icoPath)
$writer = [System.IO.BinaryWriter]::new($fileStream)
try {
    $writer.Write([uint16]0)                 # Reserved
    $writer.Write([uint16]1)                 # Type: ICO
    $writer.Write([uint16]$frames.Count)     # Number of images

    $offset = 6 + (16 * $frames.Count)
    foreach ($frame in $frames) {
        $dimension = if ($frame.Size -ge 256) { 0 } else { $frame.Size }
        $writer.Write([byte]$dimension)      # Width
        $writer.Write([byte]$dimension)      # Height
        $writer.Write([byte]0)               # Color palette count
        $writer.Write([byte]0)               # Reserved
        $writer.Write([uint16]1)             # Color planes
        $writer.Write([uint16]32)            # Bits per pixel
        $writer.Write([uint32]$frame.Data.Length)
        $writer.Write([uint32]$offset)
        $offset += $frame.Data.Length
    }

    foreach ($frame in $frames) {
        $writer.Write([byte[]]$frame.Data)
    }
} finally {
    $writer.Dispose()
    $fileStream.Dispose()
}

# ===== High-resolution copies for macOS, Linux, and the web app (PWA) =====
foreach ($largeSize in @(512, 1024)) {
    $largeBitmap = New-IconBitmap -Size $largeSize
    try {
        $largePath = Join-Path $OutputDirectory "icon-$largeSize.png"
        [System.IO.File]::WriteAllBytes($largePath, (ConvertTo-PngBytes -Bitmap $largeBitmap))
        Write-Host "Created: $largePath"
    } finally {
        $largeBitmap.Dispose()
    }
}

# icon.png is the high-resolution source electron-builder uses for macOS and Linux.
Copy-Item (Join-Path $OutputDirectory "icon-1024.png") (Join-Path $OutputDirectory "icon.png") -Force

Write-Host "Created: $icoPath"
Write-Host "Created: $(Join-Path $OutputDirectory 'icon.png') (1024x1024)"
