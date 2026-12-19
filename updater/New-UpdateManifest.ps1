#requires -Version 7.2
param(
    [Parameter(Mandatory)][string]$Package,
    [Parameter(Mandatory)][int]$Version,
    [Parameter(Mandatory)][string]$Url,
    [Parameter(Mandatory)][string]$Output,
    [Parameter(Mandatory)][string]$SigningKey
)
$ErrorActionPreference = 'Stop'
$packageFile = Get-Item -LiteralPath $Package
$keyFile = (Resolve-Path -LiteralPath $SigningKey).Path
$repository = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
if ([IO.Path]::GetRelativePath($repository, $keyFile) -notmatch '^\.\.[\\/]') {
    throw 'Keep the private signing key outside the source repository.'
}
if ($Version -le 0 -or $Url -notmatch '^https://github\.com/Sasha2000-beep/Foxium/releases/download/v\d+\.\d+\.\d+/Foxium-Windows-x64\.zip$') {
    throw 'Invalid release URL or version.'
}
$keyBytes = [Security.Cryptography.ProtectedData]::Unprotect(
    [IO.File]::ReadAllBytes($keyFile), $null,
    [Security.Cryptography.DataProtectionScope]::CurrentUser)
$rsa = [Security.Cryptography.RSACryptoServiceProvider]::new()
try {
    $rsa.PersistKeyInCsp = $false
    $rsa.FromXmlString([Text.Encoding]::UTF8.GetString($keyBytes))
    $publicSource = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'UpdatePublicKey.cs') -Raw
    $publicXml = [regex]::Match($publicSource, '<RSAKeyValue>.*?</RSAKeyValue>').Value
    if ($rsa.ToXmlString($false) -ne $publicXml) { throw 'Signing key does not match the shipped public key.' }
    $payload = [Text.Encoding]::UTF8.GetBytes(([ordered]@{
        version = $Version
        url = $Url
        sha256 = (Get-FileHash -LiteralPath $packageFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        size = $packageFile.Length
    } | ConvertTo-Json -Compress))
    $signature = $rsa.SignData($payload, [Security.Cryptography.CryptoConfig]::MapNameToOID('SHA256'))
    $manifest = [ordered]@{
        payload = [Convert]::ToBase64String($payload)
        signature = [Convert]::ToBase64String($signature)
    } | ConvertTo-Json -Compress
    [IO.File]::WriteAllText([IO.Path]::GetFullPath($Output), $manifest, [Text.UTF8Encoding]::new($false))
} finally {
    [Array]::Clear($keyBytes, 0, $keyBytes.Length)
    $rsa.Dispose()
}
