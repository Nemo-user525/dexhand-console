$taskProjectRoot = Split-Path -Parent $PSScriptRoot
$taskRuntimeRoot = 'D:\DevTools\Codex\codex-runtimes\codex-primary-runtime'
$taskToolBins = @(
    (Join-Path $taskRuntimeRoot 'dependencies\node\bin'),
    'D:\DevTools\mingw64\bin'
) | Where-Object { Test-Path -LiteralPath $_ -PathType Container }
if ($taskToolBins.Count) { $env:PATH = ($taskToolBins -join ';') + ';' + $env:PATH }
$env:NPM_CONFIG_CACHE = Join-Path $taskProjectRoot '.cache\npm'
$env:TEMP = 'D:\DevTools\Temp\dexhand'
$env:TMP = $env:TEMP
foreach ($taskDirectory in @($env:NPM_CONFIG_CACHE, $env:TEMP)) {
    if (-not (Test-Path -LiteralPath $taskDirectory)) {
        New-Item -ItemType Directory -Path $taskDirectory -Force | Out-Null
    }
}
