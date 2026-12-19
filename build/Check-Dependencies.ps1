#requires -Version 7.2
$ErrorActionPreference = 'Stop'
$inventory = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'dependencies.json') -Raw | ConvertFrom-Json
$local = [version]$inventory.chromiumVersion
$updates = @()
foreach ($channel in 'stable','beta') {
    $result = Invoke-RestMethod -Uri "https://versionhistory.googleapis.com/v1/chrome/platforms/win/channels/$channel/versions?page_size=10" -TimeoutSec 30
    $latest = $result.versions | ForEach-Object { [version]$_.version } | Sort-Object -Descending | Select-Object -First 1
    if (!$latest) { throw "Version lookup failed for $channel" }
    Write-Output "Chromium $channel version: $latest; Foxium: $local"
    if ($latest -gt $local) { $updates += "Chromium $channel $latest" }
}
$dependencies = @($inventory.gitDependencies.PSObject.Properties)
foreach ($dependency in $dependencies) {
    $query = @{commit=$dependency.Value} | ConvertTo-Json -Compress
    $result = Invoke-RestMethod -Method Post -Uri 'https://api.osv.dev/v1/query' -ContentType 'application/json' -Body $query -TimeoutSec 30
    foreach ($vulnerability in @($result.vulns)) {
        if ($vulnerability.id) {
            Write-Output "$($dependency.Name): $($vulnerability.id)"
            $updates += "$($dependency.Name) $($vulnerability.id)"
        }
    }
}
if ($updates.Count) { throw ('Manual upstream security review required: ' + ($updates -join ', ')) }
Write-Output 'No update signal was returned by the queried sources.'
