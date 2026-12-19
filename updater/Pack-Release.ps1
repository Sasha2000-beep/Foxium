#requires -Version 7.2
param(
    [Parameter(Mandatory)][string]$BuildDirectory,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [Parameter(Mandatory)][string]$Tag,
    [Parameter(Mandatory)][int]$Version,
    [Parameter(Mandatory)][string]$SigningKey
)
$ErrorActionPreference = 'Stop'
$build = (Resolve-Path -LiteralPath $BuildDirectory).Path
if ((Get-Item -LiteralPath $build).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected build directory link' }
if ($Tag -notmatch '^v\d+\.\d+\.\d+$' -or $Version -le 0) { throw 'Invalid release tag or version' }
$output = (New-Item -ItemType Directory -Force $OutputDirectory).FullName
$archive = Join-Path $output 'Foxium-Windows-x64.zip'
$manifest = Join-Path $output 'foxium-update.json'
if ((Test-Path $archive) -or (Test-Path $manifest)) { throw 'Release output already exists' }
if ((Get-Content (Join-Path $build 'foxium-version.txt')).Trim() -ne $Version.ToString()) {
    throw 'Build version does not match release version'
}
$runtime = @(
    'Foxium.exe','FoxiumUpdater.exe','foxium-version.txt','chrome.dll','chrome_renderer.dll',
    'chrome_elf.dll','chrome_wer.dll','chrome_proxy.exe','chrome_pwa_launcher.exe','chrome_100_percent.pak',
    'chrome_200_percent.pak','resources.pak','headless_command_resources.pak','icudtl.dat',
    'libEGL.dll','libGLESv2.dll','d3dcompiler_47.dll','dxcompiler.dll','v8_context_snapshot.bin','snapshot_blob.bin',
    'vk_swiftshader_icd.json','vk_swiftshader.dll','vulkan-1.dll','notification_helper.exe',
    'elevation_service.exe','elevated_tracing_service.exe','eventlog_provider.dll','msvcp140.dll',
    'msvcp140_atomic_wait.dll','vcruntime140.dll','vcruntime140_1.dll','vccorlib140.dll','dbgcore.dll','dbghelp.dll',
    'First Run','161.0.8217.0.manifest','Logo.png','SmallLogo.png','chrome.VisualElementsManifest.xml',
    'locales','resources','MEIPreload','IwaKeyDistribution','hyphen-data','angledata'
)
foreach ($required in 'Foxium.exe','FoxiumUpdater.exe','foxium-version.txt','chrome.dll','resources.pak','locales') {
    if (!(Test-Path -LiteralPath (Join-Path $build $required))) { throw "Missing $required" }
}
$zip = [IO.Compression.ZipFile]::Open($archive,[IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($name in $runtime) {
        $path = Join-Path $build $name
        if (!(Test-Path -LiteralPath $path)) { continue }
        $entry = Get-Item -LiteralPath $path
        if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link: $name" }
        if ($entry.PSIsContainer -and (Get-ChildItem -LiteralPath $path -Recurse -Directory | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint })) { throw "Unexpected directory link in $name" }
        $files = if ($entry.PSIsContainer) { Get-ChildItem -LiteralPath $path -Recurse -File } else { $entry }
        foreach ($file in $files) {
            if ($file.Extension -in '.lib','.pdb','.info') { continue }
            if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link: $($file.FullName)" }
            $relative = [IO.Path]::GetRelativePath($build,$file.FullName).Replace('\','/')
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip,$file.FullName,('Foxium/'+$relative),[IO.Compression.CompressionLevel]::Fastest) | Out-Null
        }
    }
    $license = Join-Path $PSScriptRoot '..\LICENSE.chromium'
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip,$license,'Foxium/LICENSE.chromium',[IO.Compression.CompressionLevel]::Fastest) | Out-Null
} finally { $zip.Dispose() }
$url = "https://github.com/Sasha2000-beep/Foxium/releases/download/$Tag/Foxium-Windows-x64.zip"
& "$PSScriptRoot\New-UpdateManifest.ps1" -Package $archive -Version $Version -Url $url -Output $manifest -SigningKey $SigningKey
Get-FileHash -LiteralPath $archive,$manifest | Select-Object Path,Hash
