# Installs EA75 Studio on this PC for the current Windows user:
#   - a copy of the built app and the bridge in %LOCALAPPDATA%\Programs\EA75 Studio
#   - a task, "EA75 Studio bridge", that runs the bridge with no window on http://127.0.0.1:5176
#   - a Start menu entry, "EA75 Studio", that starts the bridge if needed and opens the app in its own window
# The bridge starts only when you open the app, unless -AutoStart is given (then also at every logon).
# Run it again after changes to update the installed copy. deploy\uninstall.ps1 removes all three.
#   powershell -ExecutionPolicy Bypass -File deploy\install.ps1 [-NoBuild] [-AutoStart]
param([switch]$NoBuild, [switch]$AutoStart)
$ErrorActionPreference = 'Stop'

$repo = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $env:LOCALAPPDATA 'Programs\EA75 Studio'
$taskName = 'EA75 Studio bridge'
$port = 5176
$base = "http://127.0.0.1:$port"
$user = "$env:USERDOMAIN\$env:USERNAME"

$node = (Get-Command node -ErrorAction Stop).Source
$nodeMajor = [int]((& $node --version).TrimStart('v').Split('.')[0])
if ($nodeMajor -lt 24) { throw "The bridge needs Node.js 24 or newer; found $(& $node --version)." }
# The app window needs a browser with WebHID: Chrome first, else Microsoft Edge.
$chrome = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { throw 'Neither Google Chrome nor Microsoft Edge was found. The app needs one of them for WebHID.' }

# 1. Build the app (installing its packages first on a fresh clone).
if (-not $NoBuild) {
  Push-Location (Join-Path $repo 'app')
  try {
    if (-not (Test-Path 'node_modules')) { npm ci; if ($LASTEXITCODE) { throw 'Installing the app packages (npm ci) failed.' } }
    npm run build; if ($LASTEXITCODE) { throw 'The app build failed.' }
  } finally { Pop-Location }
}
if (-not (Test-Path (Join-Path $repo 'app\dist\index.html'))) { throw 'app\dist is missing; build the app first.' }

# 2. Stop an installed bridge that is running: first it gives back any OpenRGB device it changed.
try { Invoke-RestMethod -Method Post -Uri "$base/api/openrgb/give-back" -ContentType 'application/json' -Body '{}' -TimeoutSec 5 | Out-Null } catch { }
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $taskName }
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like "*$dest*server.ts*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

# 3. Copy the app (without source maps) and the bridge.
New-Item -ItemType Directory -Force $dest | Out-Null
foreach ($d in 'app', 'bridge') { $p = Join-Path $dest $d; if (Test-Path $p) { Remove-Item -Recurse -Force $p } }
Copy-Item -Recurse (Join-Path $repo 'app\dist') (Join-Path $dest 'app')
Get-ChildItem (Join-Path $dest 'app') -Recurse -Filter *.map | Remove-Item -Force
New-Item -ItemType Directory (Join-Path $dest 'bridge') | Out-Null
foreach ($f in 'server.ts', 'codec.ts', 'openrgb.ts', 'package.json') { Copy-Item (Join-Path $repo "bridge\$f") (Join-Path $dest 'bridge') }
Copy-Item (Join-Path $PSScriptRoot 'ea75.ico') $dest -Force
Copy-Item (Join-Path $PSScriptRoot 'launch.vbs') $dest -Force
$commit = (git -C $repo rev-parse --short HEAD 2>$null)
"EA75 Studio $commit, installed $(Get-Date -Format s)" | Set-Content -Encoding utf8 (Join-Path $dest 'version.txt')

# 4. The bridge's task. conhost --headless runs it without a console window. The Start menu entry starts it on
#    demand; with -AutoStart it also starts at every logon.
$conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
$arguments = "--headless `"$node`" `"$dest\bridge\server.ts`" --port $port --app `"$dest\app`""
$when = if ($AutoStart) { 'at logon and when the app is opened' } else { 'when the app is opened from the Start menu' }
$task = @{
  TaskName    = $taskName
  Description = "Starts EA75 Studio's bridge $when, with no window, on $base (127.0.0.1 only). It serves the installed app and relays OpenRGB requests for it. Installed by $repo\deploy\install.ps1; removed by deploy\uninstall.ps1."
  Action      = New-ScheduledTaskAction -Execute $conhost -Argument $arguments -WorkingDirectory "$dest\bridge"
  Settings    = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
  Principal   = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
}
if ($AutoStart) { $task.Trigger = New-ScheduledTaskTrigger -AtLogOn -User $user }
Register-ScheduledTask @task -Force | Out-Null
Start-ScheduledTask -TaskName $taskName

# 5. The Start menu entry: starts the bridge if needed (launch.vbs, no window), then the app in its own window.
$lnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'EA75 Studio.lnk'
$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
$s.Arguments = "`"$dest\launch.vbs`" `"$chrome`""
$s.IconLocation = "$dest\ea75.ico,0"
$s.Description = 'EA75 Studio: configurator for the EPOMAKER x AULA EA75 Max'
$s.WorkingDirectory = $dest
$s.Save()

# 6. Check that the bridge came up and serves the app.
$ok = $false
for ($i = 0; $i -lt 40 -and -not $ok; $i++) {
  try { $ok = (Invoke-WebRequest -UseBasicParsing "$base/" -TimeoutSec 2).Content -match 'data-served-by="ea75-bridge"' } catch { Start-Sleep -Milliseconds 250 }
}
if (-not $ok) { throw "The bridge did not answer on $base. See Task Scheduler, task '$taskName'." }
"Installed EA75 Studio $commit in $dest"
"Bridge running on $base (task '$taskName'; starts $when)"
"Start menu: EA75 Studio"
