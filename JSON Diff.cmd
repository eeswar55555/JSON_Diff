@echo off
rem Double-click to open JSON Diff in a standalone Edge app window.
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0launch-json-diff.ps1"
