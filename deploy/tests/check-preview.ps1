param([Parameter(Mandatory=$true)][string]$Sandbox)
$ErrorActionPreference = 'Stop'
$repo = Join-Path $Sandbox 'synthetic repo'
New-Item -ItemType Directory -Path $repo | Out-Null
$env:TEMP = $Sandbox
$env:TMP = $Sandbox
$env:GIT_CONFIG_NOSYSTEM = '1'
$env:GIT_CONFIG_GLOBAL = 'NUL'
$env:GIT_TERMINAL_PROMPT = '0'
function Invoke-FixtureGit {
  $result = & git -C $repo @args
  if ($LASTEXITCODE -ne 0) { throw 'fixture git failed' }
  return $result
}
function Assert-Blocked {
  param([string]$Reason, [string]$Expected, [hashtable]$Options)
  try {
    & $scriptPath @Options
  } catch {
    if ($_.Exception.Message -notmatch $Expected) { throw }
    Write-Output "PASS preview $Reason"
    return
  }
  throw "Did not block $Reason"
}
function Deny-Network { throw 'Unexpected network call' }
foreach ($command in 'ssh','scp','Test-NetConnection','Invoke-RestMethod','Invoke-WebRequest') {
  Set-Alias -Name $command -Value Deny-Network
}
Invoke-FixtureGit init -q
foreach ($path in 'deploy','app/scripts','app/src','public') {
  New-Item -ItemType Directory -Path (Join-Path $repo $path) | Out-Null
}
$scriptPath = Join-Path $repo 'deploy/deploy-local.ps1'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot '../deploy-local.ps1') -Destination $scriptPath
foreach ($file in 'Dockerfile','docker-compose.yml','app/package.json','app/src/index.js','app/scripts/migrate-cutover.js','app/scripts/rollback-fence.js','public/index.html','excluded.txt') {
  Set-Content -LiteralPath (Join-Path $repo $file) -Value 'synthetic'
}
Invoke-FixtureGit add -- Dockerfile docker-compose.yml app public deploy excluded.txt
Invoke-FixtureGit -c user.name=fixture -c user.email=fixture@example.invalid commit -qm fixture
$sha = Invoke-FixtureGit rev-parse HEAD
Assert-Blocked 'automatic deployment' 'BLOCKED' @{Server='fixture.invalid'}
Assert-Blocked 'floating target' 'exact 40' @{DryRun=$true;TargetSha='main'}
$result = & $scriptPath -Server fixture.invalid -DryRun -TargetSha $sha
if ($result[0] -notmatch "^PREVIEW ONLY commit=$sha sha256=([a-f0-9]{64}) archive=(.+)$") { throw 'preview output' }
$archive = $Matches[2]
if ((Get-FileHash -LiteralPath $archive).Hash -ne $Matches[1]) { throw 'archive digest' }
# Git Bash's GNU tar interprets drive letters as remote hosts.
$entries = & "$env:SystemRoot\System32\tar.exe" -tzf $archive
if ($LASTEXITCODE -ne 0 -or $entries -notcontains 'app/scripts/migrate-cutover.js' -or
    $entries -contains 'excluded.txt' -or $entries -contains 'deploy/deploy-local.ps1') { throw 'archive scope' }
Write-Output 'PASS preview archive digest and scope'
Set-Content -LiteralPath (Join-Path $repo 'app/.env') -Value 'synthetic'
Assert-Blocked 'dirty tree' 'clean worktree' @{DryRun=$true}
Invoke-FixtureGit add -- app/.env
Invoke-FixtureGit -c user.name=fixture -c user.email=fixture@example.invalid commit -qm forbidden
Assert-Blocked 'tracked private file' 'Forbidden build input' @{DryRun=$true}
