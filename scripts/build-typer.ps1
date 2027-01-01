# Compila SchermoTera-Type.exe (simulatore tastiera HID SendInput, .NET Framework 4.x)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectDir = Split-Path -Parent $here
$distDir = Join-Path $projectDir 'dist'
New-Item -ItemType Directory -Force -Path $distDir | Out-Null

$cscCandidates = @(
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
    (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
)
$csc = $cscCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $csc) { throw 'csc.exe (.NET Framework 4.x) non trovato.' }

$out = Join-Path $distDir 'SchermoTera-Type.exe'
$src = Join-Path $projectDir 'windows\SchermoTeraTyper.cs'
& $csc /nologo /target:exe /optimize+ /codepage:65001 /utf8output "/out:$out" $src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$size = [math]::Round((Get-Item $out).Length / 1KB)
Write-Host "EXE generato: $out ($size KB)"
