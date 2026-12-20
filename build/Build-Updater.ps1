#requires -Version 7.2
param([Parameter(Mandatory)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$output = (New-Item -ItemType Directory -Force -Path $OutputDirectory).FullName
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$references = @('/reference:System.Web.Extensions.dll','/reference:System.IO.Compression.dll','/reference:System.IO.Compression.FileSystem.dll')
& $csc /nologo /target:winexe /optimize+ /platform:x64 "/out:$output\FoxiumUpdater.exe" "/win32manifest:$(Join-Path $root 'updater\FoxiumUpdater.manifest')" @references (Join-Path $root 'updater\FoxiumUpdater.cs') (Join-Path $root 'updater\UpdatePublicKey.cs')
if ($LASTEXITCODE) { throw 'Updater compilation failed' }
& $csc /nologo /target:exe /platform:x64 "/out:$output\UpdaterSecurityTests.exe" @references (Join-Path $root 'tests\UpdaterSecurityTests.cs')
if ($LASTEXITCODE) { throw 'Test compilation failed' }
& (Join-Path $output 'UpdaterSecurityTests.exe') (Join-Path $output 'FoxiumUpdater.exe')
if ($LASTEXITCODE) { throw 'Updater security tests failed' }
