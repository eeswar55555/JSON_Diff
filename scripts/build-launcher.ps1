# Builds "JSON Diff.exe" (with the app icon) from launcher\JsonDiff.cs using the
# C# compiler that is part of Windows. No SDK, Node or internet needed.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { throw 'The .NET Framework C# compiler (csc.exe) was not found.' }
$exe = Join-Path $root 'JSON Diff.exe'
& $csc /nologo /target:winexe /optimize+ "/out:$exe" "/win32icon:$(Join-Path $root 'assets\app.ico')" `
    /reference:System.Windows.Forms.dll "$(Join-Path $root 'launcher\JsonDiff.cs')"
if ($LASTEXITCODE -ne 0) { throw "csc failed ($LASTEXITCODE)" }
Write-Host "Built $exe"
