$taskRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$taskExternal = Join-Path $taskRoot 'external'
$taskDestination = Join-Path $taskExternal 'tinyusb'
if (Test-Path -LiteralPath $taskDestination) { throw 'external/tinyusb already exists. Reuse it or inspect it before fetching again.' }
New-Item -ItemType Directory -Force -Path $taskExternal | Out-Null
git clone --depth 1 --branch 0.19.0 https://github.com/hathach/tinyusb.git $taskDestination
if ($LASTEXITCODE -ne 0) { throw 'TinyUSB download failed.' }
Write-Host 'TinyUSB 0.19.0 downloaded. Select the MCU/board before building its device example.'
