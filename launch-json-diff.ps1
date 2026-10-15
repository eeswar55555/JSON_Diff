# Opens JSON Diff as a chrome-less Edge "app" window (falls back to default browser).
$ErrorActionPreference = 'SilentlyContinue'

$html = Join-Path $PSScriptRoot 'src\index.html'
if (-not (Test-Path $html)) { Write-Host "Cannot find $html"; exit 1 }
$uri = ([uri]$html).AbsoluteUri   # builds file:///... with %20 for spaces

$edge = @(
    (Get-Command msedge.exe -ErrorAction SilentlyContinue).Source,
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

if ($edge) {
    # --app gives a standalone, address-bar-less window that feels like a native app
    Start-Process $edge -ArgumentList @("--app=$uri")
} else {
    Start-Process $uri   # no Edge -> open in whatever the default browser is
}
