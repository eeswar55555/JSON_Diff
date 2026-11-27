# Installs JSON Diff for the current user (no admin rights needed):
#   - builds "JSON Diff.exe" if it is missing
#   - Start Menu shortcut "JSON Diff" (search for it, pin it to the taskbar)
#   - right-click a .json file > "Open with JSON Diff"
#   - right-click files > Send to > "JSON Diff"   (select TWO files to compare them)
#   - lists JSON Diff in the "Open with" > "Choose another app" dialog
#
#   Install  : powershell -ExecutionPolicy Bypass -File scripts\install.ps1
#   Uninstall: powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -Uninstall
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$exe  = Join-Path $root 'JSON Diff.exe'

$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'JSON Diff.lnk'
$sendTo    = Join-Path ([Environment]::GetFolderPath('SendTo')) 'JSON Diff.lnk'
$classes   = 'HKCU:\Software\Classes'
$verbKey   = "$classes\SystemFileAssociations\.json\shell\JsonDiff"
$appKey    = "$classes\Applications\JSON Diff.exe"

if ($Uninstall) {
    foreach ($f in $startMenu, $sendTo) { Remove-Item $f -Force -ErrorAction SilentlyContinue }
    foreach ($k in $verbKey, $appKey) { Remove-Item $k -Recurse -Force -ErrorAction SilentlyContinue }
    Write-Host 'JSON Diff was removed from the Start Menu, Send to and the right-click menu.' -ForegroundColor Yellow
    Write-Host "Your folder and settings are untouched. Delete the folder to remove the app completely."
    return
}

if (-not (Test-Path $exe)) { & (Join-Path $PSScriptRoot 'build-launcher.ps1') }

function New-Shortcut($path, $description) {
    $ws = New-Object -ComObject WScript.Shell
    $s = $ws.CreateShortcut($path)
    $s.TargetPath = $exe
    $s.WorkingDirectory = $root
    $s.IconLocation = "$exe,0"
    $s.Description = $description
    $s.Save()
}
New-Shortcut $startMenu 'Compare two JSON files'
New-Shortcut $sendTo 'Compare two JSON files'

# Right-click menu for .json files (one file at a time; use Send to for two)
New-Item -Path "$verbKey\command" -Force | Out-Null
Set-ItemProperty -Path $verbKey -Name '(default)' -Value 'Open with JSON Diff'
Set-ItemProperty -Path $verbKey -Name 'Icon' -Value "`"$exe`",0"
Set-ItemProperty -Path "$verbKey\command" -Name '(default)' -Value "`"$exe`" `"%1`""

# "Open with" > "Choose another app" entry
New-Item -Path "$appKey\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path $appKey -Name 'FriendlyAppName' -Value 'JSON Diff'
Set-ItemProperty -Path "$appKey\shell\open\command" -Name '(default)' -Value "`"$exe`" `"%1`""
New-Item -Path "$appKey\SupportedTypes" -Force | Out-Null
Set-ItemProperty -Path "$appKey\SupportedTypes" -Name '.json' -Value ''

Write-Host ''
Write-Host 'JSON Diff is installed.' -ForegroundColor Green
Write-Host '  * Start Menu: type "JSON Diff"'
Write-Host '  * Right-click a .json file > Open with JSON Diff'
Write-Host '  * Select two files > right-click > Send to > JSON Diff  (compares them)'
Write-Host '  * Want a double-click on .json to open it here? Right-click a .json file >'
Write-Host '    Open with > Choose another app > JSON Diff > Always.'
Write-Host 'Nothing runs in the background; closing the window closes the app.'
