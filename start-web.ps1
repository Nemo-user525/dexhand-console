$taskRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $taskRoot
. (Join-Path $taskRoot 'scripts\dev-env.ps1')
$taskNode = Get-Command node -ErrorAction SilentlyContinue
Write-Host 'Open http://localhost:4173 in desktop Chrome or Edge. Ctrl+C stops the server.'
if ($taskNode) { & $taskNode.Source 'server.mjs' }
elseif (Get-Command python -ErrorAction SilentlyContinue) { python -m http.server 4173 --bind 127.0.0.1 --directory dist }
else { throw 'Node.js or Python is required to serve this local website.' }
