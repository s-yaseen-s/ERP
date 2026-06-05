# scripts/generate_ssl.ps1
# Generates a self-signed TLS certificate for the ERP system.
# Requires OpenSSL on PATH (bundled with Git for Windows).
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/generate_ssl.ps1

$SslDir = Join-Path (Split-Path $PSScriptRoot -Parent) "nginx\ssl"
New-Item -ItemType Directory -Force -Path $SslDir | Out-Null

$Cert = Join-Path $SslDir "erp.crt"
$Key  = Join-Path $SslDir "erp.key"

if (-not (Get-Command openssl -ErrorAction SilentlyContinue)) {
    Write-Error "OpenSSL not found. Install Git for Windows (includes OpenSSL) or add openssl to PATH."
    exit 1
}

openssl req -x509 -nodes -days 3650 -newkey rsa:2048 `
    -keyout $Key `
    -out    $Cert `
    -subj   "/C=EG/ST=Giza/O=ERP System/CN=erp.local"

Write-Host "Certificate : $Cert"
Write-Host "Private key : $Key"
Write-Host ""
Write-Host "Valid for 10 years. Add erp.local to your hosts file (C:\Windows\System32\drivers\etc\hosts):"
Write-Host "  127.0.0.1   erp.local"
