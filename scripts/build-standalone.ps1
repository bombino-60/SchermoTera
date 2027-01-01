# Compila SchermoTera.exe standalone: un unico eseguibile con Node.js portatile e tutta l'app.
# Output: release\SchermoTera.exe
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectDir = Split-Path -Parent $here
$releaseDir = Join-Path $projectDir 'release'
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null

# Assicura gli helper aggiornati
& powershell -ExecutionPolicy Bypass -File (Join-Path $here 'build-hidcapture.ps1')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& powershell -ExecutionPolicy Bypass -File (Join-Path $here 'build-typer.ps1')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$nodeExe = $env:NODE_EXE
if (-not $nodeExe) {
    $candidates = @(
        'C:\Program Files\nodejs\node.exe',
        'C:\Program Files (x86)\nodejs\node.exe',
        (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
    )
    $nodeExe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $nodeExe -or -not (Test-Path $nodeExe)) { throw 'node.exe non trovato. Imposta NODE_EXE con il percorso di node.exe.' }

$stage = Join-Path $env:TEMP ('schermotera-standalone-' + [guid]::NewGuid().ToString('N'))
$zip = Join-Path $env:TEMP ('schermotera-runtime-' + [guid]::NewGuid().ToString('N') + '.zip')
try {
    New-Item -ItemType Directory -Force -Path $stage | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $stage 'lib'),(Join-Path $stage 'public'),(Join-Path $stage 'commands'),(Join-Path $stage 'dist') | Out-Null
    Copy-Item $nodeExe (Join-Path $stage 'node.exe')
    Copy-Item (Join-Path $projectDir 'server.mjs') $stage
    Copy-Item (Join-Path $projectDir 'package.json') $stage
    Copy-Item (Join-Path $projectDir 'lib\*') (Join-Path $stage 'lib')
    Copy-Item (Join-Path $projectDir 'public\*') (Join-Path $stage 'public')
    Copy-Item (Join-Path $projectDir 'commands\*') (Join-Path $stage 'commands')
    Copy-Item (Join-Path $projectDir 'dist\*') (Join-Path $stage 'dist')

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

    $cscCandidates = @(
        (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
        (Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
    )
    $csc = $cscCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $csc) { throw 'csc.exe (.NET Framework 4.x) non trovato.' }

    $out = Join-Path $releaseDir 'SchermoTera.exe'
    $src = Join-Path $projectDir 'windows\SchermoTeraLauncher.cs'
    $fwDir = Split-Path -Parent $csc
    $compRef = Join-Path $fwDir 'System.IO.Compression.dll'
    $compFileRef = Join-Path $fwDir 'System.IO.Compression.FileSystem.dll'
    & $csc /nologo /target:exe /optimize+ /codepage:65001 /utf8output "/r:$compRef" "/r:$compFileRef" "/resource:$zip,runtime.zip" "/out:$out" $src
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $size = [math]::Round((Get-Item $out).Length / 1MB, 1)
    Write-Host "Standalone generato: $out ($size MB)"
} finally {
    try { if (Test-Path $stage) { Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue } } catch { }
    try { if (Test-Path $zip) { Remove-Item -Force $zip -ErrorAction SilentlyContinue } } catch { }
}
