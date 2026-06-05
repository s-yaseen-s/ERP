# scripts/uninstall_service.ps1
# Run as Administrator

$ServiceName = "ERP-System"
nssm stop    $ServiceName
nssm remove  $ServiceName confirm
Write-Host "Service '$ServiceName' removed."
