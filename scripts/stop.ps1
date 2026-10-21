$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$serverFile = Join-Path $root 'server\index.js'
$matches = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine.IndexOf($serverFile, [System.StringComparison]::OrdinalIgnoreCase) -ge 0
})
if ($matches.Count -eq 0) {
    Write-Host 'Green Travel is not running through this project launcher.'
    exit 0
}
foreach ($process in $matches) {
    Stop-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
}
Write-Host 'Green Travel stopped. Your saved data is unchanged.'
