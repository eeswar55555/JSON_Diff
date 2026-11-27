@echo off
rem Double-click to remove JSON Diff from the Start Menu, Send to and the right-click menu.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1" -Uninstall
echo.
pause
