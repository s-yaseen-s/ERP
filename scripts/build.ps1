# scripts/build.ps1
# Builds the React frontend for production.
# Output goes to frontend/dist/ — point nginx 'root' at this folder.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/build.ps1

$Root       = Split-Path $PSScriptRoot -Parent
$FrontendDir = Join-Path $Root "frontend"

Write-Host "Installing frontend dependencies..."
Set-Location $FrontendDir
npm install --prefer-offline

Write-Host "Building frontend..."
npm run build

$Dist = Join-Path $FrontendDir "dist"
if (Test-Path $Dist) {
    Write-Host ""
    Write-Host "Build complete: $Dist"
    Write-Host "Point nginx 'root' at: $Dist"
} else {
    Write-Error "Build failed — dist/ folder not found."
    exit 1
}
