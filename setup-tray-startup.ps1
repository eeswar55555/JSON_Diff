# Registers JSON Diff in the Windows Registry Run key so it:
#   1. Starts automatically at login
#   2. Appears in Task Manager > Startup apps as "JSON Diff Tray" (enable/disable there)
#
#   Add   : powershell -ExecutionPolicy Bypass -File .\setup-tray-startup.ps1
#   Remove: powershell -ExecutionPolicy Bypass -File .\setup-tray-startup.ps1 -Remove
param([switch]$Remove)

$ErrorActionPreference = 'Stop'
$regPath = "HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run"
$regName = "JSON Diff Tray"

if ($Remove) {
    Remove-ItemProperty -Path $regPath -Name $regName -ErrorAction SilentlyContinue
    Write-Host "Removed: JSON Diff Tray is no longer in startup." -ForegroundColor Yellow
    return
}

$vbsPath = Join-Path $PSScriptRoot 'Start-JsonDiff-Tray.vbs'
if (-not (Test-Path $vbsPath)) {
    Write-Error "Start-JsonDiff-Tray.vbs not found next to this script."
    exit 1
}

# Registry value: full path to wscript.exe + full path to the .vbs (both quoted)
$wscript  = "$env:SystemRoot\System32\wscript.exe"
$regValue = "`"$wscript`" `"$vbsPath`""
Set-ItemProperty -Path $regPath -Name $regName -Value $regValue

Write-Host ""
Write-Host "Done! JSON Diff Tray added to startup." -ForegroundColor Green
Write-Host ""
Write-Host "In Task Manager -> Startup apps, you will now see:" -ForegroundColor White
Write-Host "  Name   : JSON Diff Tray" -ForegroundColor Cyan
Write-Host "  Status : Enabled  (right-click to Disable/Enable)" -ForegroundColor Cyan
Write-Host ""
Write-Host "To start it RIGHT NOW: double-click Start-JsonDiff-Tray.vbs" -ForegroundColor White
Write-Host "To remove from startup: run this script with -Remove" -ForegroundColor Gray
