# scripts/install_service.ps1
# Installs the ERP backend as a Windows service using NSSM.
# Requirements:
#   - Run as Administrator
#   - NSSM on PATH (download from https://nssm.cc/download)
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File install_service.ps1

$ServiceName = "ERP-System"
$Root        = Split-Path $PSScriptRoot -Parent
$BackendDir  = Join-Path $Root "backend"
$LogDir      = Join-Path $BackendDir "logs"
$RunScript   = Join-Path $BackendDir "run.py"
$PythonExe   = (Get-Command python -ErrorAction Stop).Source

if (-not (Get-Command nssm -ErrorAction SilentlyContinue)) {
    Write-Error "NSSM not found. Download from https://nssm.cc/download and add nssm.exe to PATH."
    exit 1
}

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

Write-Host "Installing service '$ServiceName'..."

nssm install   $ServiceName $PythonExe $RunScript
nssm set       $ServiceName AppDirectory     $BackendDir
nssm set       $ServiceName DisplayName      "ERP System Backend"
nssm set       $ServiceName Description      "ERP System FastAPI backend (uvicorn)"
nssm set       $ServiceName Start            SERVICE_AUTO_START
nssm set       $ServiceName AppStdout        (Join-Path $LogDir "stdout.log")
nssm set       $ServiceName AppStderr        (Join-Path $LogDir "stderr.log")
nssm set       $ServiceName AppRotateFiles   1
nssm set       $ServiceName AppRotateSeconds 86400   # rotate daily

nssm start $ServiceName
Write-Host "Service '$ServiceName' installed and started."
Write-Host "Logs: $LogDir"
