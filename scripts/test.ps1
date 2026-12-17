$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'dev-env.ps1')
Push-Location -LiteralPath $taskProjectRoot
try {
    & node --test 'tests/*.test.mjs'
    if ($LASTEXITCODE -ne 0) { throw 'JavaScript tests failed.' }
    & gcc -std=c99 -Wall -Wextra -Werror -pedantic -Ifirmware/usb_device tests/device_test.c firmware/usb_device/dexhand_device.c -o tests/device_test.exe
    if ($LASTEXITCODE -ne 0) { throw 'Firmware test compilation failed.' }
    & '.\tests\device_test.exe'
    if ($LASTEXITCODE -ne 0) { throw 'Firmware tests failed.' }
}
finally { Pop-Location }
