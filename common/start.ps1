# 方向幕を横長のディスプレイ（3840x1100、1920x480 など）に全画面で表示する
# 各フォルダの start.bat から呼ばれる。-Dir = 表示するフォルダ、Data = その中のデータファイル（省略すると roll.txt）
param([string]$Data = 'roll.txt', [Parameter(Mandatory = $true)][string]$Dir)

# 横幅が高さのこの倍数以上なら「横長」とみなす
# 3840x1100 = 3.5、1920x480 = 4.0。普通の 16:9 = 1.8、ウルトラワイドの 21:9 = 2.4 は含まない
$WideRatio = 3.0

# 表示先を選ぶ。横長のもの → それ以外の順で、どちらもプライマリ以外を優先する
function Select-RollScreen($Screens) {
    $Screens | Sort-Object `
        @{ Expression = { $_.Bounds.Width / $_.Bounds.Height -ge $WideRatio }; Descending = $true },
        @{ Expression = { [bool]$_.Primary } },
        @{ Expression = { $_.DeviceName } } | Select-Object -First 1
}

# 表示するフォルダからの相対パスか、フルパス（start.bat へのドラッグ＆ドロップ）で指定できる
$root = [IO.Path]::GetFullPath($Dir).TrimEnd('\') + '\'
$dataPath = if ([IO.Path]::IsPathRooted($Data)) { $Data } else { Join-Path $root $Data }
if (-not (Test-Path -LiteralPath $dataPath -PathType Leaf)) {
    Write-Host "データファイルが見つかりません: $Data"
    Write-Host '使えるデータファイル:'
    Get-ChildItem -LiteralPath $root -Filter *.txt | Where-Object { Select-String -LiteralPath $_.FullName -Pattern '^\s*\[コマ\]' -Encoding UTF8 -Quiet } | ForEach-Object { Write-Host "  $($_.Name)" }
    exit 1
}
$dataPath = [IO.Path]::GetFullPath($dataPath)
if ($dataPath.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) {
    $dataUrl = $dataPath.Substring($root.Length).Replace('\', '/')
} else {
    $dataUrl = 'file:///' + $dataPath.Replace('\', '/')
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type 'using System.Runtime.InteropServices; public static class Dpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
[Dpi]::SetProcessDPIAware() | Out-Null

$screen = Select-RollScreen ([System.Windows.Forms.Screen]::AllScreens)
$b = $screen.Bounds
if ($b.Width / $b.Height -lt $WideRatio) {
    Write-Host '横長のディスプレイが見つからないため、次の表示先を使います。'
}
Write-Host "データ: $dataUrl"
Write-Host "表示先: $($screen.DeviceName)  X=$($b.X) Y=$($b.Y) $($b.Width)x$($b.Height)"

$edge = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { Write-Host 'Microsoft Edge が見つかりません。'; exit 1 }

$url = ([Uri](Join-Path $root 'index.html')).AbsoluteUri + '?data=' + [Uri]::EscapeDataString($dataUrl)
# 普段使いのEdgeと分けるための専用プロファイル（起動オプションを確実に効かせるため）
$profileDir = Join-Path $env:LOCALAPPDATA 'HoukoumakuDisplay\EdgeProfile'

$edgeArgs = @(
    "--kiosk", $url,
    "--edge-kiosk-type=fullscreen",
    "--window-position=$($b.X),$($b.Y)",
    "--window-size=$($b.Width),$($b.Height)",
    "--user-data-dir=`"$profileDir`"",
    "--no-first-run",
    "--allow-file-access-from-files",
    "--autoplay-policy=no-user-gesture-required"
)
Start-Process -FilePath $edge -ArgumentList $edgeArgs
Write-Host '終了するときは、方向幕の画面をクリックしてから Alt+F4 を押してください。'
