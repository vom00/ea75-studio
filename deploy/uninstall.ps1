# Removes what deploy\install.ps1 added: the logon task, the Start menu entry and the installed copy. Before stopping
# the bridge it asks it to give back any OpenRGB device it changed. Chrome's own data for the app (its offline copy and
# the keyboard permission for 127.0.0.1:5176) stays until you clear it in Chrome.
#   powershell -ExecutionPolicy Bypass -File deploy\uninstall.ps1
$ErrorActionPreference = 'Stop'
$dest = Join-Path $env:LOCALAPPDATA 'Programs\EA75 Studio'
$taskName = 'EA75 Studio bridge'

try { Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:5176/api/openrgb/give-back' -ContentType 'application/json' -Body '{}' -TimeoutSec 5 | Out-Null } catch { }
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $taskName
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  "Removed the logon task '$taskName'."
}
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like "*$dest*server.ts*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
$lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'EA75 Studio.lnk'
if (Test-Path $lnk) { Remove-Item -Force $lnk; 'Removed the Start menu entry.' }
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest; "Removed $dest." }
