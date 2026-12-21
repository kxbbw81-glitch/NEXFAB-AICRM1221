<#
.SYNOPSIS
  NexFab AI CRM — 本机零配置本地部署与启动脚本（自动使用本地 SQLite，不动生产 MySQL schema）
#>

param(
  [int]$Port = 3000,
  [switch]$InitOnly,
  [switch]$DevMode
)

$ErrorActionPreference = "Stop"
$RepoDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RepoDir

Write-Host "[NexFab Local] 1/4 生成本地 SQLite Prisma Schema（不动主 MySQL schema）..." -ForegroundColor Cyan
$mysqlSchema = Get-Content (Join-Path $RepoDir "prisma\schema.prisma") -Raw -Encoding UTF8
$sqliteSchema = $mysqlSchema -replace 'provider\s*=\s*"mysql"', 'provider = "sqlite"'
$sqliteSchema = $sqliteSchema -replace '\s+@db\.(LongText|Text|VarChar\(\d+\))', ''
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
$localSchemaPath = Join-Path $RepoDir "prisma\schema.local.prisma"
[System.IO.File]::WriteAllText($localSchemaPath, $sqliteSchema, $utf8NoBom)

New-Item -ItemType Directory -Force -Path (Join-Path $RepoDir "db") | Out-Null
$localEnv = @"
DATABASE_URL="file:../db/local.db"
NEXT_PUBLIC_BASE_PATH=""
SESSION_COOKIE_SECURE="false"
AUTH_SECRET="nexfab-local-dev-auth-secret-32chars"
PII_ENCRYPTION_KEY="nexfab-local-dev-pii-key-32chars"
MUSE_WEBHOOK_SECRET="nexfab-local-muse-secret"
NEXT_PUBLIC_WHATSAPP_PLUGIN_URL="http://127.0.0.1:5193/whatsapp-plugin/"
"@
[System.IO.File]::WriteAllText((Join-Path $RepoDir ".env"), $localEnv, $utf8NoBom)

Write-Host "[NexFab Local] 2/4 同步本地数据库表结构 db/local.db..." -ForegroundColor Cyan
& npx.cmd prisma generate --schema="$localSchemaPath"
if ($LASTEXITCODE -ne 0) { throw "prisma generate 失败" }
& npx.cmd prisma db push --schema="$localSchemaPath"
if ($LASTEXITCODE -ne 0) { throw "prisma db push 失败" }

Write-Host "[NexFab Local] 3/4 检查并初始化 5 个默认角色账号（不覆盖已有数据）..." -ForegroundColor Cyan
& node scripts/seed-local-roles.mjs
if ($LASTEXITCODE -ne 0) { throw "初始化账号失败" }

if ($InitOnly) {
  Write-Host "[NexFab Local] 仅初始化完成。" -ForegroundColor Green
  exit 0
}

if ($DevMode) {
  Write-Host "[NexFab Local] 4/4 启动本地开发服务 http://127.0.0.1:$Port ..." -ForegroundColor Green
  & npx.cmd next dev -p $Port -H 127.0.0.1
} else {
  Write-Host "[NexFab Local] 4/4 构建并启动本地生产服务 http://127.0.0.1:$Port ..." -ForegroundColor Green
  & npx.cmd next build
  if ($LASTEXITCODE -ne 0) { throw "next build 失败" }
  $standaloneDir = Join-Path $RepoDir ".next\standalone"
  if (Test-Path (Join-Path $standaloneDir "server.js")) {
    New-Item -ItemType Directory -Force -Path (Join-Path $standaloneDir ".next") | Out-Null
    Copy-Item -Recurse -Force (Join-Path $RepoDir ".next\static") (Join-Path $standaloneDir ".next\static")
    if (Test-Path (Join-Path $RepoDir "public")) {
      Copy-Item -Recurse -Force (Join-Path $RepoDir "public") (Join-Path $standaloneDir "public")
    }
    $env:PORT = "$Port"
    $env:HOSTNAME = "127.0.0.1"
    $env:NODE_ENV = "production"
    & node (Join-Path $standaloneDir "server.js")
  } else {
    & npx.cmd next start -p $Port -H 127.0.0.1
  }
}
