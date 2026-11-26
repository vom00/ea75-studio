# Runs elevated. Captures USB traffic of one device on one USBPcap root hub until a flag file appears.
# Usage (elevated): capture.ps1 -Out <file.pcap> -Flag <stop.flag> [-Hub \\.\USBPcap1] [-Devices 11]
param(
  [Parameter(Mandatory)] [string]$Out,
  [Parameter(Mandatory)] [string]$Flag,
  [string]$Hub = '\\.\USBPcap1',
  [string]$Devices = '11',
  [int]$MaxMinutes = 20
)
$log = "$Out.log"
"start $(Get-Date -Format o) hub=$Hub devices=$Devices" | Out-File $log
$exe = 'C:\Program Files\USBPcap\USBPcapCMD.exe'
$cmdArgs = "-d `"$Hub`" -o `"$Out`" --devices $Devices --inject-descriptors -s 65535"
$p = Start-Process -FilePath $exe -ArgumentList $cmdArgs -PassThru -WindowStyle Hidden
$deadline = (Get-Date).AddMinutes($MaxMinutes)
while (-not (Test-Path $Flag) -and -not $p.HasExited -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 250 }
Start-Sleep -Milliseconds 1500
if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force }
"stop $(Get-Date -Format o) exited=$($p.HasExited) size=$((Get-Item $Out -ErrorAction SilentlyContinue).Length)" | Out-File $log -Append
