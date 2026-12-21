param(
  [Parameter(Mandatory = $true)]
  [string]$SourceDir,
  [string]$ServerRoot = "D:\NexFabAICRM",
  [string]$ServiceName = "NexFabAICRM",
  [int]$Port = 3000
)

$ErrorActionPreference = "Stop"

if (Test-Path "C:\Program Files\nodejs") {
  $env:PATH = "C:\Program Files\nodejs;$env:PATH"
}

function Write-Log {
  param([string]$Message)
  $ts = Get-Date -Format "HH:mm:ss"
  Write-Host "[$ts] [NexFab AI CRM Deploy] $Message"
}

$envFile = Join-Path $ServerRoot ".env"
$appDir = Join-Path $ServerRoot "app"
$backupDir = Join-Path $ServerRoot "backups"

if (-not (Test-Path $envFile)) {
  throw "Safety check failed: $envFile not found. Please initialize $envFile with MySQL DATABASE_URL on LM-01 first."
}

New-Item -ItemType Directory -Force -Path $appDir, $backupDir | Out-Null

# 1. Load production .env into build context & build while service stays online
Write-Log "Step 1/5: Installing dependencies & building Next.js standalone in staging..."
Copy-Item -Path $envFile -Destination (Join-Path $SourceDir ".env") -Force

Push-Location $SourceDir
try {
  & npm.cmd install --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw "npm install failed" }

  & npx.cmd prisma generate
  if ($LASTEXITCODE -ne 0) { throw "prisma generate failed" }

  # Safe additive MySQL schema sync (never uses --accept-data-loss)
  & npx.cmd prisma db push
  if ($LASTEXITCODE -ne 0) { throw "prisma db push failed" }

  & npx.cmd next build
  if ($LASTEXITCODE -ne 0) { throw "next build failed" }

  # Assemble standalone runtime assets
  $standalone = Join-Path $SourceDir ".next\standalone"
  New-Item -ItemType Directory -Force -Path (Join-Path $standalone ".next\static"), (Join-Path $standalone "public") | Out-Null
  Copy-Item -Path (Join-Path $SourceDir ".next\static\*") -Destination (Join-Path $standalone ".next\static") -Recurse -Force
  if (Test-Path (Join-Path $SourceDir "public")) {
    Copy-Item -Path (Join-Path $SourceDir "public\*") -Destination (Join-Path $standalone "public") -Recurse -Force
  }
  Copy-Item -Path $envFile -Destination (Join-Path $standalone ".env") -Force
} finally {
  Pop-Location
}

# 2. Stop only NexFabAICRM service (keep GoodJobMySQL, GoodJobWhatsApp, GoodJobFrpc online)
Write-Log "Step 2/5: Stopping $ServiceName..."
Stop-Service -Name $ServiceName -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

# 3. Sync standalone build & workers into ServerRoot\app (preserving .env and backups)
Write-Log "Step 3/5: Syncing standalone bundle & Hostinger workers to $appDir..."
robocopy (Join-Path $SourceDir ".next\standalone") $appDir /MIR /NFL /NDL /NJH /NJS /XF ".env" | Out-Null
if ($LASTEXITCODE -gt 7) { throw "robocopy standalone failed with code $LASTEXITCODE" }
$global:LASTEXITCODE = 0

$workersDest = Join-Path $ServerRoot "workers"
New-Item -ItemType Directory -Force -Path $workersDest | Out-Null
if (Test-Path (Join-Path $SourceDir "workers")) {
  Copy-Item -Path (Join-Path $SourceDir "workers\*") -Destination $workersDest -Recurse -Force
}

# 4. Restart service & ensure FRPC tunnel stays online
Write-Log "Step 4/5: Starting $ServiceName..."
$svc = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($null -ne $svc) {
  Start-Service -Name $ServiceName
} else {
  Write-Log "WARNING: Windows service '$ServiceName' not registered yet. Run server via: node $appDir\server.js"
}
$frpc = Get-Service -Name "GoodJobFrpc" -ErrorAction SilentlyContinue
if ($null -ne $frpc -and $frpc.Status -ne "Running") {
  Start-Service -Name "GoodJobFrpc" -ErrorAction SilentlyContinue
}

# 5. Healthcheck
Write-Log "Step 5/5: Verifying HTTP health on http://127.0.0.1:$Port/ ..."
$healthy = $false
for ($i = 1; $i -le 15; $i++) {
  try {
    $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -UseBasicParsing -TimeoutSec 5
    if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400) {
      $healthy = $true
      break
    }
  } catch {
    Start-Sleep -Seconds 2
  }
}

if (-not $healthy) {
  Write-Log "Healthcheck did not return 2xx yet (check if Windows service $ServiceName is configured)."
} else {
  Write-Log "Deploy succeeded and http://127.0.0.1:$Port/ is healthy!"
}
