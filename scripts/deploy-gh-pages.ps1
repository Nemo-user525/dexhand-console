$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$distDir = Join-Path $repoRoot 'dist'
$stageDir = Join-Path 'D:\DevTools\Temp\dexhand' 'gh-pages-stage'

if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
New-Item -ItemType Directory -Path $stageDir -Force | Out-Null
Copy-Item -Path (Join-Path $distDir '*') -Destination $stageDir -Recurse -Force
Copy-Item -Path (Join-Path $distDir '.nojekyll') -Destination $stageDir -Force

$remoteUrl = (git -C $repoRoot remote get-url origin).Trim()
if (-not $remoteUrl) { throw 'origin remote is not configured.' }

git -C $stageDir init -b gh-pages
git -C $stageDir add -A
git -C $stageDir commit -m 'Deploy DEXHAND 16-DOF console to GitHub Pages'
git -C $stageDir remote add origin $remoteUrl
git -C $stageDir push -f origin gh-pages
Write-Host 'Deployed dist/ to gh-pages successfully.'
