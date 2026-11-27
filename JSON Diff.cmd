@echo off
rem Double-click to open JSON Diff. Passing files works too:  "JSON Diff.cmd" a.json b.json
if exist "%~dp0JSON Diff.exe" (
  start "" "%~dp0JSON Diff.exe" %*
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0launch-json-diff.ps1"
)
