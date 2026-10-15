#Requires -Version 5.1
# JSON Diff Tray Host
# - Sits in the system tray (no window shown at startup).
# - Left-click the icon  : open/focus the JSON Diff window.
# - Right-click the icon : menu with "Open JSON Diff" and "Quit".
# - Closing the Edge window (X button) hides only the window; tray persists.
# - "Quit" in the menu   : closes the Edge window AND removes the tray icon.
#
# Launch via Start-JsonDiff-Tray.vbs so no console window appears.

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# Makes this process identifiable in Task Manager -> Details -> "Window title" column
try { $host.UI.RawUI.WindowTitle = "JSON Diff Tray" } catch {}

# Resolve project root (works both when run directly and via .vbs)
$root = $PSScriptRoot
if (-not $root) { $root = Split-Path -Parent $MyInvocation.MyCommand.Definition }

$uri  = ([uri](Join-Path $root 'src\index.html')).AbsoluteUri

# Find Edge executable
$edge = @(
    (Get-Command msedge.exe -ErrorAction SilentlyContinue).Source,
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

$wsh            = New-Object -ComObject WScript.Shell
$script:edgePid = $null

# ---------------------------------------------------------------- #
#  Core actions
# ---------------------------------------------------------------- #
function Show-JD {
    # Try to bring an existing JSON Diff window to the front
    if ($wsh.AppActivate("JSON Diff")) { return }

    # Window not open — launch a new Edge app window
    if ($edge) {
        $p = Start-Process $edge -ArgumentList "--app=$uri" -PassThru
        $script:edgePid = $p.Id
    }
}

function Exit-JD {
    # Close the Edge window (if we launched it)
    if ($script:edgePid) {
        try { Stop-Process -Id $script:edgePid -Force -ErrorAction SilentlyContinue } catch {}
        $script:edgePid = $null
    }
    $script:ni.Visible = $false
    $script:ni.Dispose()
    [System.Windows.Forms.Application]::Exit()
}

# ---------------------------------------------------------------- #
#  Tray icon — built from source.png if present, else a generic icon
# ---------------------------------------------------------------- #
$iconFile      = Join-Path $root 'src\source.png'
$script:icoBmp = $null   # kept alive to prevent GC while icon is in use

if (Test-Path $iconFile) {
    try {
        $src = [System.Drawing.Image]::FromFile($iconFile)
        $bmp = New-Object System.Drawing.Bitmap 32, 32
        $g   = [System.Drawing.Graphics]::FromImage($bmp)
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.DrawImage($src, 0, 0, 32, 32)
        $g.Dispose(); $src.Dispose()
        $script:icoBmp = $bmp
        $ico = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
    } catch {
        $ico = [System.Drawing.SystemIcons]::Application
    }
} else {
    $ico = [System.Drawing.SystemIcons]::Application
}

# ---------------------------------------------------------------- #
#  Right-click context menu
# ---------------------------------------------------------------- #
$menu = New-Object System.Windows.Forms.ContextMenuStrip

$mi_open      = New-Object System.Windows.Forms.ToolStripMenuItem 'Open JSON Diff'
$mi_open.Font = New-Object System.Drawing.Font ($mi_open.Font, [System.Drawing.FontStyle]::Bold)
$mi_open.add_Click({ Show-JD })

$mi_sep  = New-Object System.Windows.Forms.ToolStripSeparator

$mi_quit = New-Object System.Windows.Forms.ToolStripMenuItem 'Quit'
$mi_quit.add_Click({ Exit-JD })

$menu.Items.AddRange(
    [System.Windows.Forms.ToolStripItem[]]@($mi_open, $mi_sep, $mi_quit)
)

# ---------------------------------------------------------------- #
#  NotifyIcon
# ---------------------------------------------------------------- #
$script:ni = New-Object System.Windows.Forms.NotifyIcon
$script:ni.Icon             = $ico
$script:ni.Text             = 'JSON Diff'
$script:ni.Visible          = $true
$script:ni.ContextMenuStrip = $menu

# Left-click  → open/focus
$script:ni.add_MouseClick({
    param($s, $e)
    if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Show-JD }
})

# ---------------------------------------------------------------- #
#  Message loop — blocks here until Exit-JD calls Application::Exit
# ---------------------------------------------------------------- #
[System.Windows.Forms.Application]::Run()
