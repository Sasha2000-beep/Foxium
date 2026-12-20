#requires -Version 7.2
$ErrorActionPreference = 'Stop'
$directory = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\security-data')).Path
$domainFile = Join-Path $directory 'foxium-phishing-domains.txt'
$temporary = Join-Path $directory ('foxium-phishing-domains-' + [guid]::NewGuid().ToString('N') + '.tmp')
$source = 'https://hole.cert.pl/domains/v2/domains.txt'
try {
    & curl.exe -4 --fail --silent --show-error --proto '=https' --connect-timeout 15 --max-time 120 --max-redirs 0 --output $temporary $source
    if ($LASTEXITCODE) { throw 'Official CERT Polska list download failed' }
    $item = Get-Item -LiteralPath $temporary
    if ($item.Length -gt 5MB -or $item.Length -lt 1000) { throw 'Unexpected list size' }
    $domains = [IO.File]::ReadAllLines($temporary)
    if ($domains.Length -lt 100 -or $domains.Length -gt 500000 -or ($domains | Where-Object { $_ -notmatch '^[A-Za-z0-9.-]{3,253}$' } | Select-Object -First 1)) {
        throw 'Unexpected domain list format'
    }
    $metadata = [ordered]@{
        source = $source
        retrievedAt = [DateTimeOffset]::UtcNow.ToString('o')
        sha256 = (Get-FileHash -LiteralPath $temporary -Algorithm SHA256).Hash.ToLowerInvariant()
        entries = $domains.Length
        bytes = $item.Length
    }
    Move-Item -LiteralPath $temporary -Destination $domainFile -Force
    [IO.File]::WriteAllText((Join-Path $directory 'metadata.json'), ($metadata | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
    $metadata | ConvertTo-Json
} finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
}
