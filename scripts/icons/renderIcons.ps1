# Nexcord Mobile, the iOS version of Nexcord
# Copyright (c) 2026 Axiethic Ltd NEX
# SPDX-License-Identifier: GPL-3.0-or-later

# アイコンの絵（24 の升目の SVG のパス）を、白い PNG にする（Windows の WPF で描く）。
# build.mts から呼ぶ。入力は [{ key, mode: "stroke" | "fill", width, paths: [...] }] の JSON、
# 出力は { key: base64 の PNG } の JSON。
# このファイルは BOM 付きの UTF-8 で保存する（Windows PowerShell 5.1 は BOM がないと Shift_JIS として読み、
# 日本語のコメントの次の行が壊れて、前のアイコンの形で塗ってしまった）。

param(
    [Parameter(Mandatory = $true)][string]$InputPath,
    [Parameter(Mandatory = $true)][string]$OutputPath,
    [int]$Size = 72
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName PresentationCore, WindowsBase

$items = Get-Content -LiteralPath $InputPath -Raw -Encoding UTF8 | ConvertFrom-Json
$scale = $Size / 24.0
$result = [ordered]@{}

foreach ($item in $items) {
    $visual = New-Object System.Windows.Media.DrawingVisual
    $context = $visual.RenderOpen()
    $context.PushTransform((New-Object System.Windows.Media.ScaleTransform($scale, $scale)))
    foreach ($d in $item.paths) {
        if ($item.mode -eq "fill") {
            # 塗りは SVG の fill-rule="evenodd" と同じ（WPF のパスの書き方で F0）
            $geometry = [System.Windows.Media.Geometry]::Parse("F0 $d")
            $context.DrawGeometry([System.Windows.Media.Brushes]::White, $null, $geometry)
        } else {
            $geometry = [System.Windows.Media.Geometry]::Parse($d)
            $pen = New-Object System.Windows.Media.Pen([System.Windows.Media.Brushes]::White, [double]$item.width)
            $pen.StartLineCap = [System.Windows.Media.PenLineCap]::Round
            $pen.EndLineCap = [System.Windows.Media.PenLineCap]::Round
            $pen.LineJoin = [System.Windows.Media.PenLineJoin]::Round
            $context.DrawGeometry($null, $pen, $geometry)
        }
    }
    $context.Pop()
    $context.Close()

    $bitmap = New-Object System.Windows.Media.Imaging.RenderTargetBitmap($Size, $Size, 96, 96, [System.Windows.Media.PixelFormats]::Pbgra32)
    $bitmap.Render($visual)
    $encoder = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
    $encoder.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
    $stream = New-Object System.IO.MemoryStream
    $encoder.Save($stream)
    $result[$item.key] = [Convert]::ToBase64String($stream.ToArray())
    $stream.Dispose()
}

$json = $result | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText($OutputPath, $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Output "$($result.Count) 枚を描きました"
