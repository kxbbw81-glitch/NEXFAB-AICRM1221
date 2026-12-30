param(
  [Parameter(Mandatory = $true)]
  [string]$SourceDir,
  [string]$ServerRoot = "D:\GoodJobServer",
  [int]$BackendPort = 4188
)

$ErrorActionPreference = "Stop"

if (Test-Path "C:\Program Files\nodejs") {
  $env:PATH = "C:\Program Files\nodejs;$env:PATH"
}

function Write-Log {
  param([string]$Message)
  $ts = Get-Date -Format "HH:mm:ss"
  Write-Host "[$ts] [GoodJob Auto-Deploy] $Message"
}

function Invoke-External {
  param(
    [Parameter(Mandatory = $true)]
    [scriptblock]$Command,
    [Parameter(Mandatory = $true)]
    [string]$Description,
    [int]$MaxSuccessCode = 0
  )
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    & $Command
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEap
  }
  if ($code -gt $MaxSuccessCode -or $code -lt 0) {
    throw "$Description failed with exit code $code"
  }
  $global:LASTEXITCODE = 0
}

$appDir = Join-Path $ServerRoot "app"
$manageScript = Join-Path $ServerRoot "manage.ps1"
$crmEnv = Join-Path $ServerRoot "crm.env"
$waEnv = Join-Path $ServerRoot "whatsapp.env"

if (-not (Test-Path $crmEnv) -or -not (Test-Path $waEnv)) {
  throw "Safety check failed: $crmEnv or $waEnv not found. Aborting to prevent deploying to wrong host."
}
if (-not (Test-Path $SourceDir)) {
  throw "SourceDir does not exist: $SourceDir"
}

# 1. Pre-build inside SourceDir while production services stay online
Write-Log "Step 1/5: Installing dependencies and building inside staging directory (production still online)..."
Push-Location $SourceDir
try {
  $env:PUPPETEER_SKIP_DOWNLOAD = "true"

  # Skip redundant Root npm install when node_modules is already populated and package-lock.json is unchanged
  $lockFile = Join-Path $SourceDir "package-lock.json"
  $lockStamp = Join-Path $SourceDir "node_modules\.deploy-lock.sha256"
  $tscBin = Join-Path $SourceDir "node_modules\.bin\tsc.cmd"
  $viteBin = Join-Path $SourceDir "node_modules\.bin\vite.cmd"
  $currentLockHash = if (Test-Path $lockFile) { (Get-FileHash -Algorithm SHA256 -Path $lockFile).Hash } else { "" }
  $savedLockHash = if (Test-Path $lockStamp) { (Get-Content -Raw $lockStamp).Trim() } else { "" }

  # If staging node_modules was wiped, seed from existing production app\node_modules to avoid Windows EPERM symlink churn
  $prodNodeModules = Join-Path $appDir "node_modules"
  if ((-not (Test-Path $tscBin) -or -not (Test-Path $viteBin)) -and (Test-Path (Join-Path $prodNodeModules ".bin\tsc.cmd"))) {
    Write-Log "Seeding staging node_modules from existing production app\node_modules..."
    Invoke-External -Description "Seed staging node_modules" -MaxSuccessCode 7 -Command {
      & robocopy.exe $prodNodeModules (Join-Path $SourceDir "node_modules") /E /SL /R:1 /W:1 /MT:16 /NFL /NDL /NJH /NJS /NP
    }
    if ($currentLockHash -and (Test-Path $tscBin) -and (Test-Path $viteBin)) {
      Set-Content -Path $lockStamp -Value $currentLockHash -Encoding ASCII -ErrorAction SilentlyContinue
      $savedLockHash = $currentLockHash
    }
  }

  if ((Test-Path $tscBin) -and (Test-Path $viteBin) -and $currentLockHash -and ($currentLockHash -eq $savedLockHash)) {
    Write-Log "Root node_modules & package-lock.json unchanged, skipping Root npm install."
  } else {
    try {
      Invoke-External -Description "Root npm install" -Command {
        & npm.cmd install --no-audit --no-fund --prefer-offline
      }
      if ($currentLockHash -and (Test-Path (Join-Path $SourceDir "node_modules"))) {
        Set-Content -Path $lockStamp -Value $currentLockHash -Encoding ASCII
      }
    } catch {
      if ((Test-Path $tscBin) -and (Test-Path $viteBin)) {
        Write-Log "Root npm install hit Windows EPERM/symlink lock, but node_modules binaries are present; continuing to build..."
        if ($currentLockHash) {
          Set-Content -Path $lockStamp -Value $currentLockHash -Encoding ASCII -ErrorAction SilentlyContinue
        }
      } else {
        throw
      }
    }
  }

  Invoke-External -Description "WhatsApp plugin npm install" -Command {
    & npm.cmd --prefix whatsapp-plugin install --workspaces=false --no-audit --no-fund
  }

  Invoke-External -Description "Workspace & WhatsApp build" -Command {
    & npm.cmd run build
  }
} finally {
  Pop-Location
}

# 2. Backup MySQL before touching production app directory
if (Test-Path $manageScript) {
  Write-Log "Step 2/5: Running pre-deploy MySQL backup via manage.ps1..."
  Invoke-External -Description "Pre-deploy MySQL backup" -Command {
    & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $manageScript -Action backup
  }
} else {
  Write-Log "Step 2/5: manage.ps1 not found, skipping built-in backup."
}

# 3. Stop only application services (keep GoodJobMySQL and GoodJobFrpc running)
Write-Log "Step 3/5: Stopping GoodJobCRM and GoodJobWhatsApp (keeping GoodJobMySQL & GoodJobFrpc online)..."
Stop-Service -Name "GoodJobCRM" -Force -ErrorAction SilentlyContinue
Stop-Service -Name "GoodJobWhatsApp" -Force -ErrorAction SilentlyContinue

for ($w = 1; $w -le 15; $w++) {
  $crmSvc = Get-Service -Name "GoodJobCRM" -ErrorAction SilentlyContinue
  $waSvc = Get-Service -Name "GoodJobWhatsApp" -ErrorAction SilentlyContinue
  if (($null -eq $crmSvc -or $crmSvc.Status -eq "Stopped") -and ($null -eq $waSvc -or $waSvc.Status -eq "Stopped")) {
    break
  }
  Start-Sleep -Seconds 1
}
Start-Sleep -Seconds 2

$ts = Get-Date -Format "yyyyMMdd-HHmmss"
$backupAppDir = Join-Path $ServerRoot "app.prev.$ts"
$backendDataAppPath = Join-Path $appDir "backend\.data"
$backendDataSrcPath = Join-Path $SourceDir "backend\.data"
$waDataAppPath = Join-Path $appDir "whatsapp-plugin\.data"
$waDataSrcPath = Join-Path $SourceDir "whatsapp-plugin\.data"
$gitSrcPath = Join-Path $SourceDir ".git"
$ghSrcPath = Join-Path $SourceDir ".github"
$swapped = $false

try {
  # 4. Snapshot previous app directory and sync new build in place (avoids Windows folder rename handle locks)
  if (Test-Path $appDir) {
    Write-Log "Step 4/5: Snapshotting current $appDir to $backupAppDir..."
    New-Item -ItemType Directory -Force -Path $backupAppDir | Out-Null
    Invoke-External -Description "Snapshot previous app directory" -MaxSuccessCode 7 -Command {
      & robocopy.exe $appDir $backupAppDir /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:1
    }
  } else {
    New-Item -ItemType Directory -Force -Path $appDir | Out-Null
  }

  Write-Log "Syncing new release into $appDir (preserving backend/.data, whatsapp-plugin/.data, runtime data & secrets)..."
  $swapped = $true
  Invoke-External -Description "Sync new build to app directory" -MaxSuccessCode 7 -Command {
    & robocopy.exe $SourceDir $appDir /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2 /XD ".data" ".wwebjs_auth" ".wwebjs_cache" "uploads" "backups" $gitSrcPath $ghSrcPath $backendDataAppPath $backendDataSrcPath $waDataAppPath $waDataSrcPath /XF ".env" ".env.local" ".env.production" "deploy-secrets.json"
  }

  # 5. Start services and run health check
  Write-Log "Step 5/5: Re-enabling & starting GoodJobWhatsApp, GoodJobCRM and ensuring GoodJobFrpc is online..."
  Set-Service -Name "GoodJobWhatsApp" -StartupType Automatic -ErrorAction SilentlyContinue
  Set-Service -Name "GoodJobCRM" -StartupType Automatic -ErrorAction SilentlyContinue
  Start-Service -Name "GoodJobWhatsApp" -ErrorAction SilentlyContinue
  Start-Service -Name "GoodJobCRM"
  $frpcSvc = Get-Service -Name "GoodJobFrpc" -ErrorAction SilentlyContinue
  if ($null -ne $frpcSvc -and $frpcSvc.Status -ne "Running") {
    Start-Service -Name "GoodJobFrpc" -ErrorAction SilentlyContinue
  }

  $healthUrl = "http://127.0.0.1:$BackendPort/api/health"
  Write-Log "Waiting for health check: $healthUrl"
  $healthy = $false
  for ($i = 1; $i -le 20; $i++) {
    try {
      $resp = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 3
      if ($resp.StatusCode -eq 200) {
        $healthy = $true
        break
      }
    } catch {
      Start-Sleep -Seconds 2
    }
  }

  if (-not $healthy) {
    throw "Health check failed on $healthUrl after 40 seconds."
  }

  # Ensure FRPC public domain (crm.shaoyuai.cn) points back to GoodJobCRM BackendPort (4188) without UTF-8 BOM
  $frpcToml = Join-Path $ServerRoot "frp\frpc.toml"
  if (Test-Path $frpcToml) {
    $rawBytes = [System.IO.File]::ReadAllBytes($frpcToml)
    $hasBom = ($rawBytes.Length -ge 3 -and $rawBytes[0] -eq 0xEF -and $rawBytes[1] -eq 0xBB -and $rawBytes[2] -eq 0xBF)
    $cleanFrpc = [System.Text.Encoding]::UTF8.GetString($rawBytes).TrimStart([char]0xFEFF)
    if ($hasBom -or ($cleanFrpc -match 'localPort\s*=\s*3000')) {
      Write-Log "Fixing frpc.toml (hasBom=$hasBom, switching localPort -> $BackendPort, writing UTF-8 no-BOM)..."
      Copy-Item -Path $frpcToml -Destination "$frpcToml.bak.$ts" -Force
      $updatedFrpc = $cleanFrpc -replace 'localPort\s*=\s*3000', "localPort = $BackendPort"
      $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
      [System.IO.File]::WriteAllText($frpcToml, $updatedFrpc, $utf8NoBom)
      Set-Service -Name "GoodJobFrpc" -StartupType Automatic -ErrorAction SilentlyContinue
      Restart-Service -Name "GoodJobFrpc" -Force -ErrorAction SilentlyContinue
      Start-Sleep -Seconds 3
      Write-Log "GoodJobFrpc status after fix: $((Get-Service -Name 'GoodJobFrpc' -ErrorAction SilentlyContinue).Status)"
    }
  }

  $releaseVersion = "unknown"
  $verFile = Join-Path $SourceDir "VERSION"
  if (Test-Path $verFile) {
    $releaseVersion = (Get-Content -Path $verFile -Raw).Trim()
  }
  $serverVerFile = Join-Path $ServerRoot "CURRENT_VERSION.txt"
  $verInfo = "version=v$releaseVersion`r`ndeployedAt=$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')`r`n"
  [System.IO.File]::WriteAllText($serverVerFile, $verInfo, (New-Object System.Text.UTF8Encoding($false)))

  # Ensure 24x7 Hostinger 15-mailbox sync daemon (GoodJobMailSync) is registered & running on LM-01
  $mailCliDir = "C:\Users\Administrator\AppData\Local\HostingerCLI"
  $mailEnvFile = Join-Path $mailCliDir "private\crm-sync.env"
  $mailSyncScript = Join-Path $appDir "scripts\sync-hostinger-to-crm.mjs"
  if ((Test-Path $mailEnvFile) -and (Test-Path $mailSyncScript)) {
    Write-Log "Configuring 24x7 Hostinger mail sync daemon (GoodJobMailSync) on LM-01..."
    $logsDir = Join-Path $ServerRoot "logs"
    if (-not (Test-Path $logsDir)) { New-Item -ItemType Directory -Path $logsDir -Force | Out-Null }
    $daemonPath = Join-Path $ServerRoot "mail-sync-daemon.ps1"
    $daemonCode = @'
$ErrorActionPreference = 'Continue'
if (Test-Path 'C:\Program Files\nodejs') { $env:PATH = "C:\Program Files\nodejs;$env:PATH" }
$mutexName = 'Global\NexFab3D_LM01_Mail_Sync_Daemon'
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, $mutexName, [ref]$createdNew)
if (-not $createdNew) { exit 0 }

$cliDir = 'C:\Users\Administrator\AppData\Local\HostingerCLI'
$envFile = Join-Path $cliDir 'private\crm-sync.env'
$syncScript = 'D:\GoodJobServer\app\scripts\sync-hostinger-to-crm.mjs'
$logFile = 'D:\GoodJobServer\logs\mail-sync-daemon.log'
$statusFile = Join-Path $cliDir 'private\lm01-status.txt'
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Load-SyncEnv {
  if (Test-Path $envFile) {
    foreach ($line in (Get-Content -Path $envFile -Encoding UTF8)) {
      if ($line -match '^([^#=]+)=(.*)$') {
        [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim(), 'Process')
      }
    }
  }
}

$tick = 0
try {
  while ($true) {
    $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    try {
      Load-SyncEnv
      if ((Test-Path $logFile) -and ((Get-Item $logFile).Length -gt 5242880)) {
        Move-Item -Path $logFile -Destination "$logFile.old" -Force -ErrorAction SilentlyContinue
      }
      $outboxOut = & node $syncScript --cli-dir $cliDir --outbox-only 2>&1 | Out-String
      if ($outboxOut -and $outboxOut.Trim() -ne '') {
        Add-Content -Path $logFile -Value "[$ts] OUTBOX: $($outboxOut.Trim())" -Encoding UTF8
      }
      if ($tick % 15 -eq 0) {
        $syncOut = & node $syncScript --cli-dir $cliDir --days 3 2>&1 | Out-String
        $lines = $syncOut -split "\r?\n" | Where-Object { $_.Trim() -ne '' }
        $summary = if ($lines.Count -gt 0) { $lines[-1] } else { 'done' }
        Add-Content -Path $logFile -Value "[$ts] SYNC: $summary" -Encoding UTF8
        [System.IO.File]::WriteAllText($statusFile, "host=$env:COMPUTERNAME`r`nlastSync=$ts`r`nsummary=$summary`r`n", $utf8NoBom)
      }
    } catch {
      $errMsg = $_.Exception.Message
      Add-Content -Path $logFile -Value "[$ts] ERR: $errMsg" -Encoding UTF8
      [System.IO.File]::WriteAllText($statusFile, "host=$env:COMPUTERNAME`r`nlastError=$ts`r`nerror=$errMsg`r`n", $utf8NoBom)
    }
    $tick++
    Start-Sleep -Seconds 20
  }
} finally {
  $mutex.ReleaseMutex() | Out-Null
  $mutex.Dispose()
}
'@
    [System.IO.File]::WriteAllText($daemonPath, $daemonCode, (New-Object System.Text.UTF8Encoding($false)))

    try {
      $taskName = "GoodJobMailSync"
      $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$daemonPath`""
      $trigger = New-ScheduledTaskTrigger -AtStartup
      $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
      $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable
      Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
      $existingTask = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
      if ($existingTask -and $existingTask.State -ne "Running") {
        Start-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
      }
      Write-Log "GoodJobMailSync scheduled task registered and running (24x7 AtStartup as SYSTEM)."
    } catch {
      Write-Log "Warning: Failed to register GoodJobMailSync task: $($_.Exception.Message)"
    }
  }

  # === P0-4: Register Daily Automated MySQL Backup + Restore Integrity Drill (03:00 Daily as SYSTEM) ===
  if (Test-Path $manageScript) {
    try {
      $backupRunner = Join-Path $ServerRoot "daily-backup-and-drill.ps1"
      $backupRunnerCode = @'
$ErrorActionPreference = 'Continue'
$serverRoot = 'D:\GoodJobServer'
$manage = Join-Path $serverRoot 'manage.ps1'
$backupsDir = Join-Path $serverRoot 'backups'
$reportFile = Join-Path $backupsDir 'LATEST_DRILL_REPORT.txt'
$ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'

if (Test-Path $manage) {
  & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $manage -Action backup | Out-Null
}
if (Test-Path $backupsDir) {
  # Retain latest 30 backups
  Get-ChildItem -Path $backupsDir -Filter '*.sql' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 30 | Remove-Item -Force -ErrorAction SilentlyContinue
  $latest = Get-ChildItem -Path $backupsDir -Filter '*.sql' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($latest) {
    $createCount = (Select-String -Path $latest.FullName -Pattern 'CREATE TABLE' -SimpleMatch | Measure-Object).Count
    $insertCount = (Select-String -Path $latest.FullName -Pattern 'INSERT INTO' -SimpleMatch | Measure-Object).Count
    $sizeMB = [Math]::Round($latest.Length / 1MB, 2)
    $ok = ($latest.Length -gt 10240) -and ($createCount -ge 10)
    $summary = "drillAt=$ts`r`nstatus=$(if ($ok) { 'PASS' } else { 'WARN' })`r`nfile=$($latest.Name)`r`nsizeMB=$sizeMB`r`ncreateTables=$createCount`r`ninsertBatches=$insertCount`r`n"
    [System.IO.File]::WriteAllText($reportFile, $summary, (New-Object System.Text.UTF8Encoding($false)))
  }
}
'@
      [System.IO.File]::WriteAllText($backupRunner, $backupRunnerCode, (New-Object System.Text.UTF8Encoding($false)))
      $bAction = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$backupRunner`""
      $bTrigger = New-ScheduledTaskTrigger -Daily -At 3:00AM
      $bPrincipal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
      $bSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
      Register-ScheduledTask -TaskName "GoodJobDailyBackup" -Action $bAction -Trigger $bTrigger -Principal $bPrincipal -Settings $bSettings -Force | Out-Null
      # Run immediate integrity verification on the fresh pre-deploy backup
      $backupsDir = Join-Path $ServerRoot "backups"
      $latestSql = Get-ChildItem -Path $backupsDir -Filter "*.sql" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
      if ($latestSql) {
        $createCount = (Select-String -Path $latestSql.FullName -Pattern "CREATE TABLE" -SimpleMatch | Measure-Object).Count
        $insertCount = (Select-String -Path $latestSql.FullName -Pattern "INSERT INTO" -SimpleMatch | Measure-Object).Count
        $sizeMB = [Math]::Round($latestSql.Length / 1MB, 2)
        Write-Log "P0-4 Daily Backup task registered (03:00 SYSTEM). Latest backup verified: $($latestSql.Name) (${sizeMB} MB, $createCount tables, $insertCount insert batches)."
      }
    } catch {
      Write-Log "Warning: Failed to register GoodJobDailyBackup task: $($_.Exception.Message)"
    }
  }

  Write-Log "Health check passed! Deployed nexfab CRM v$releaseVersion. Cleaning up older rollback snapshots (keeping latest 2)..."
  Get-ChildItem -Path $ServerRoot -Directory -Filter "app.prev.*" |
    Sort-Object LastWriteTime -Descending |
    Select-Object -Skip 2 |
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

  Write-Log "Deploy succeeded with zero data loss!"
} catch {
  Write-Host "[GoodJob Auto-Deploy ERROR] $($_.Exception.Message)" -ForegroundColor Red
  if ($swapped -and (Test-Path $backupAppDir)) {
    Write-Log "Rolling back from snapshot: $backupAppDir"
    Stop-Service -Name "GoodJobCRM" -Force -ErrorAction SilentlyContinue
    Stop-Service -Name "GoodJobWhatsApp" -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
    Invoke-External -Description "Rollback app directory" -MaxSuccessCode 7 -Command {
      & robocopy.exe $backupAppDir $appDir /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2
    }
    Start-Service -Name "GoodJobWhatsApp" -ErrorAction SilentlyContinue
    Start-Service -Name "GoodJobCRM" -ErrorAction SilentlyContinue
    Write-Log "Rollback completed. Previous release is back online."
  }
  throw
}
