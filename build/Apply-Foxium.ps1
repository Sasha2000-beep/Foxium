#requires -Version 7.2
param([Parameter(Mandatory)][string]$ChromiumSource)
$ErrorActionPreference = 'Stop'
$source = (Resolve-Path -LiteralPath $ChromiumSource).Path
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$revision = '18e1ca44e38f74a1ed499754b45d24491a350db1'
if ((git -C $source rev-parse HEAD) -ne $revision) { throw 'Incorrect Chromium revision' }
if (git -C $source status --porcelain --untracked-files=no) { throw 'Use an unmodified Chromium checkout' }
$patch = Join-Path $project 'patches/chromium.patch'
git -C $source apply --check --binary $patch
if ($LASTEXITCODE) { throw 'Patch verification failed' }
$overlay = Join-Path $project 'chromium-overlay'
$files = Get-ChildItem -LiteralPath $overlay -Recurse -File
foreach ($file in $files) {
    $relative = [IO.Path]::GetRelativePath($overlay, $file.FullName)
    if (Test-Path -LiteralPath (Join-Path $source $relative)) { throw "Overlay destination already exists: $relative" }
}
git -C $source apply --binary $patch
if ($LASTEXITCODE) { throw 'Patch application failed' }
foreach ($file in $files) {
    $relative = [IO.Path]::GetRelativePath($overlay, $file.FullName)
    $target = Join-Path $source $relative
    New-Item -ItemType Directory -Force (Split-Path $target) | Out-Null
    Copy-Item -LiteralPath $file.FullName -Destination $target
}
Write-Output 'Foxium patch and component extension applied.'
