# scripts/schedule_backup.ps1
# Registers a daily 2 AM backup task in Windows Task Scheduler.
# Run once as Administrator.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/schedule_backup.ps1

$TaskName  = "ERP-Daily-Backup"
$Root      = Split-Path $PSScriptRoot -Parent
$Script    = Join-Path $Root "backend\backup.py"
$PythonExe = (Get-Command python -ErrorAction Stop).Source

# Remove existing task if present
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue

$Action   = New-ScheduledTaskAction -Execute $PythonExe -Argument "`"$Script`""
$Trigger  = New-ScheduledTaskTrigger -Daily -At "02:00AM"
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
$Principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -RunLevel Highest

Register-ScheduledTask `
    -TaskName  $TaskName `
    -Action    $Action `
    -Trigger   $Trigger `
    -Settings  $Settings `
    -Principal $Principal `
    -Force | Out-Null

Write-Host "Backup task '$TaskName' registered — runs daily at 2:00 AM."
Write-Host "Backups saved to: ~\.erp_system\data\backups\"
Write-Host ""
Write-Host "To run a manual backup now:"
Write-Host "  python `"$Script`""
