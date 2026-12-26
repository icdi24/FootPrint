# Offline candidate preview only. No server lookup, SSH, upload or activation.
[CmdletBinding()]
param(
  [string]$Server, # Accepted for compatibility with old -DryRun invocations. Never used.
  [switch]$DryRun,
  [string]$TargetSha
)

$ErrorActionPreference = 'Stop'
if (-not $DryRun) {
  throw 'BLOCKED: automatic deployment retired. Use -DryRun for offline packaging only. Follow deploy/README.md for controlled cutover and rollback.'
}

function Invoke-LocalGit {
  $result = & git --no-replace-objects -C (Split-Path -Parent $PSScriptRoot) @args
  if ($LASTEXITCODE -ne 0) { throw 'Local git check or archive failed.' }
  return $result
}

$head = Invoke-LocalGit rev-parse --verify HEAD
if ($head -cnotmatch '^[0-9a-f]{40}$' -or ($PSBoundParameters.ContainsKey('TargetSha') -and $TargetSha -cne $head)) {
  throw 'Expected the exact 40-character SHA of the checked-out candidate.'
}
if (Invoke-LocalGit status --porcelain) { throw 'Use a clean worktree for candidate review.' }

# Only the Docker build inputs and Compose file. Reject symlinks, gitlinks,
# quoted/ambiguous paths and private/runtime artifacts even when tracked.
$inputs = @('Dockerfile', 'docker-compose.yml', 'app', 'public')
$tree = Invoke-LocalGit -c core.quotePath=false ls-tree -r $head -- @inputs
$paths = foreach ($entry in $tree) {
  if ($entry -cnotmatch "^100(644|755) blob [0-9a-f]{40}`t([^`t]+)$") {
    throw 'Unexpected tree entry.'
  }
  $file = $Matches[2]
  if ($file.StartsWith('"') -or $file -match '(^|/)(\.env[^/]*|\.ssh|\.npmrc|id_rsa|id_ed25519|node_modules|control|data|runtime|sites|backups?)(/|$)|\.(apk|pem|key|p12|pfx|jks|dump|sqlite|sql|keystore)$') {
    throw 'Forbidden build input. Inspect the tracked files.'
  }
  $file
}
foreach ($required in 'Dockerfile','docker-compose.yml','app/package.json','app/src/index.js','app/scripts/migrate-cutover.js','app/scripts/rollback-fence.js','public/index.html') {
  if ($paths -cnotcontains $required) { throw "Missing build input $required" }
}

$dir = Join-Path ([IO.Path]::GetTempPath()) ('fp-preview-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir | Out-Null
$archive = Join-Path $dir "$head.tar.gz"
Invoke-LocalGit archive --format=tar.gz "-o" $archive $head -- @inputs
if ((Get-Item -LiteralPath $archive).Length -eq 0) { throw 'Empty archive.' }
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash.ToLowerInvariant()
Write-Output "PREVIEW ONLY commit=$head sha256=$hash archive=$archive"
Write-Output 'No remote actions. Review the archive and follow deploy/README.md. Release remains BLOCKED.'
