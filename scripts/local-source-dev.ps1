[CmdletBinding()]
param(
  [ValidateSet('start', 'status', 'logs', 'rebuild')]
  [string]$Action = 'start',

  [ValidateSet('blue', 'green')]
  [string]$WorkerSlot = 'green',

  [string]$WorkerBuildId = '',

  [string]$EnvFile = 'D:\AI短剧\waoowaoo-v0.5.0-beta.1\.env',
  [string]$ProjectName = 'waoowaoo-050-beta1',
  [string]$AppDataPath = 'D:\AI短剧\waoowaoo-v0.5.0-beta.1\data',
  [string]$AppLogPath = 'D:\AI短剧\waoowaoo-v0.5.0-beta.1\docker-logs'
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repoRoot

foreach ($requiredPath in @($EnvFile, $AppDataPath, $AppLogPath)) {
  if (-not (Test-Path -LiteralPath $requiredPath)) {
    throw "Required local path does not exist: $requiredPath"
  }
}

$fingerprintInputs = @(
  'package.json',
  'package-lock.json',
  'ee/package.json',
  'ee/package-lock.json',
  'Dockerfile',
  'docker/development/entrypoint.sh'
)
$fingerprintMaterial = foreach ($relativePath in $fingerprintInputs) {
  $fullPath = Join-Path $repoRoot $relativePath
  if (Test-Path -LiteralPath $fullPath) {
    '{0}:{1}' -f $relativePath, (Get-FileHash -LiteralPath $fullPath -Algorithm SHA256).Hash
  }
}
$fingerprintBytes = [System.Text.Encoding]::UTF8.GetBytes(($fingerprintMaterial -join "`n"))
$sha256 = [System.Security.Cryptography.SHA256]::Create()
try {
  $dependencyFingerprint = ([System.BitConverter]::ToString($sha256.ComputeHash($fingerprintBytes))).Replace('-', '').Substring(0, 16).ToLowerInvariant()
} finally {
  $sha256.Dispose()
}

$env:COMPOSE_PROJECT_NAME = $ProjectName
$env:WAO_LIVE_DEV_ENV_FILE = (Resolve-Path -LiteralPath $EnvFile).Path.Replace('\', '/')
$env:WAO_EXISTING_APP_DATA_PATH = (Resolve-Path -LiteralPath $AppDataPath).Path.Replace('\', '/')
$env:WAO_EXISTING_APP_LOG_PATH = (Resolve-Path -LiteralPath $AppLogPath).Path.Replace('\', '/')
$env:WAO_LIVE_DEV_DEPENDENCY_FINGERPRINT = $dependencyFingerprint
$env:WAO_LIVE_DEV_IMAGE = "waoowaoo-development:$dependencyFingerprint"

$composeFiles = @(
  '-f', 'docker-compose.yml',
  '-f', 'docker-compose.self-hosted.yml',
  '-f', 'docker-compose.local-minio.yml',
  '-f', 'docker-compose.local-source-development.yml'
)
$workerService = "temporal-worker-$WorkerSlot"

function Invoke-Compose {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments)
  & docker compose --env-file $EnvFile -p $ProjectName @composeFiles @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "docker compose failed with exit code $LASTEXITCODE"
  }
}

if ($Action -eq 'status') {
  Invoke-Compose ps app $workerService caddy mysql redis temporal minio
  exit 0
}

if ($Action -eq 'logs') {
  Invoke-Compose logs --tail 200 --follow app $workerService
  exit 0
}

if (-not $WorkerBuildId) {
  $existingWorkerId = & docker ps -aq --filter "name=$ProjectName-$workerService-1" | Select-Object -First 1
  if ($existingWorkerId) {
    $existingWorkerEnvironment = & docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' $existingWorkerId
    $WorkerBuildId = ($existingWorkerEnvironment | Where-Object { $_ -like 'TEMPORAL_WORKER_BUILD_ID=*' } | Select-Object -First 1) -replace '^TEMPORAL_WORKER_BUILD_ID=', ''
  }
}
if (-not $WorkerBuildId) {
  $buildIdVariable = "TEMPORAL_WORKER_$($WorkerSlot.ToUpperInvariant())_BUILD_ID"
  $WorkerBuildId = (Get-Content -LiteralPath $EnvFile | Where-Object { $_ -like "$buildIdVariable=*" } | Select-Object -Last 1) -replace "^$buildIdVariable=", ''
}
if (-not $WorkerBuildId -or $WorkerBuildId.EndsWith('-unused', [System.StringComparison]::Ordinal)) {
  throw "Pass -WorkerBuildId with the current Temporal build id for the $WorkerSlot slot."
}

Set-Item -Path "Env:TEMPORAL_WORKER_$($WorkerSlot.ToUpperInvariant())_BUILD_ID" -Value $WorkerBuildId
Set-Item -Path "Env:TEMPORAL_WORKER_$($WorkerSlot.ToUpperInvariant())_REPLICAS" -Value '1'

$imageExists = $false
& docker image inspect $env:WAO_LIVE_DEV_IMAGE *> $null
if ($LASTEXITCODE -eq 0) {
  $imageExists = $true
}

if ($Action -eq 'rebuild' -or -not $imageExists) {
  Write-Host "Building one dependency image: $env:WAO_LIVE_DEV_IMAGE"
  Invoke-Compose build app
} else {
  Write-Host "Dependency image unchanged; skipping Docker build: $env:WAO_LIVE_DEV_IMAGE"
}

Write-Host 'Applying additive schema changes from the mounted source...'
Invoke-Compose run --rm --no-deps app-schema

Write-Host "Starting mounted source on Web and $workerService..."
Invoke-Compose up --detach --no-deps --force-recreate app $workerService
Invoke-Compose up --detach --no-deps caddy

$deadline = (Get-Date).AddMinutes(2)
do {
  try {
    $response = Invoke-WebRequest -Uri 'https://localhost:1443/zh' -SkipCertificateCheck -TimeoutSec 5
    if ($response.StatusCode -eq 200) {
      Write-Host 'LIVE_SOURCE_DEV_READY:https://localhost:1443/zh'
      exit 0
    }
  } catch {
    Start-Sleep -Seconds 2
  }
} while ((Get-Date) -lt $deadline)

Invoke-Compose ps app $workerService
Invoke-Compose logs --tail 120 app $workerService
throw 'The local source development services did not become ready within two minutes.'
