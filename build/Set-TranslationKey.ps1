#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateSet('Yandex','DeepL','Microsoft')]
    [string]$Provider,
    [switch]$Remove
)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Windows Credential Manager is required.' }

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class FoxiumTranslationCredential {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct Credential {
        public uint Flags, Type;
        public string TargetName, Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
        public uint Persist, AttributeCount;
        public IntPtr Attributes;
        public string TargetAlias, UserName;
    }
    [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredWrite(ref Credential credential, uint flags);
    [DllImport("advapi32.dll", EntryPoint = "CredDeleteW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredDelete(string target, uint type, uint flags);

    public static void Save(string target, string json) {
        byte[] bytes = Encoding.UTF8.GetBytes(json);
        IntPtr blob = Marshal.AllocHGlobal(bytes.Length);
        try {
            Marshal.Copy(bytes, 0, blob, bytes.Length);
            Credential credential = new Credential {
                Type = 1, TargetName = target, CredentialBlobSize = (uint)bytes.Length,
                CredentialBlob = blob, Persist = 2, UserName = "Foxium"
            };
            if (!CredWrite(ref credential, 0))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        } finally {
            Array.Clear(bytes, 0, bytes.Length);
            Marshal.Copy(bytes, 0, blob, bytes.Length);
            Marshal.FreeHGlobal(blob);
        }
    }
    public static void Remove(string target) {
        if (!CredDelete(target, 1, 0) && Marshal.GetLastWin32Error() != 1168)
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    }
}
'@

$target = "Foxium/Translate/$Provider"
if ($Remove) {
    [FoxiumTranslationCredential]::Remove($target)
    Write-Output "Credential removed for $Provider."
    return
}

$config = @{}
if ($Provider -eq 'Yandex') {
    $config.folder = Read-Host 'Yandex Cloud folder ID'
} elseif ($Provider -eq 'Microsoft') {
    $config.region = Read-Host 'Azure Translator region (blank for global resource)'
}
$secret = Read-Host "API key for $Provider" -AsSecureString
if (!$secret.Length) { throw 'An API key is required.' }
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
    $config.key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    [FoxiumTranslationCredential]::Save($target, ($config | ConvertTo-Json -Compress))
    Write-Output "Credential saved locally for $Provider."
} finally {
    $config.Clear()
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secret.Dispose()
}
