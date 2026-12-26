#!/usr/bin/env bash
# Git Bash + Windows PowerShell 5.1, Node 22+. No Docker, database or server.
set -euo pipefail
cd "$(dirname "$0")/.."
bash -n remote-deploy.sh
node --check check-instance.js
node --check tests/fixture.js
sandbox=$(mktemp -d)
printf 'Local evidence: %s\n' "$(cygpath -m "$sandbox")"
TRACE=$(cygpath -m "$sandbox/trace")
FIXTURE=$(cygpath -m "$PWD/tests/fixture.js")
export TRACE FIXTURE
export APP_DIR=/opt/footprint
export CID=$(printf '%064d' 1)
export IMAGE=sha256:$(printf '%064d' 2)
export MSYS2_ARG_CONV_EXCL='*'
unset NODE_OPTIONS GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY
for name in docker pg_restore sudo ssh scp curl chown; do
  cp tests/mock.sh "$sandbox/$name"
  chmod +x "$sandbox/$name"
done
export PATH="$sandbox:$PATH"
[[ $(command -v docker) == "$sandbox/docker" && $(command -v pg_restore) == "$sandbox/pg_restore" ]]
printf 'PGDMPfixture' > "$sandbox/backup"
sum=$(sha256sum < "$sandbox/backup")
sum=${sum%% *}
printf 'fixture-session-token\n' > "$sandbox/session"

check() {
  local want=$1 name=$2 output code=0
  export SCENARIO=$name
  shift 2
  : > "$TRACE"
  output=$(bash remote-deploy.sh "$@" < "$sandbox/session" 2>&1) || code=$?
  if [[ $code != "$want" || $output == *fixture-* || $output == *'PASS'* && $want != 0 ]] ||
      grep -q FORBIDDEN "$TRACE"; then
    echo "FAIL $name (exit $code)" >&2
    exit 1
  fi
  if [[ $want == 0 ]]; then
    [[ $output == *PASS* ]]
  else
    [[ $output == *BLOCKED* ]]
  fi
  case $name in
    default|branch|tarball|sync|rollback|bypass|abbreviated) [[ ! -s $TRACE ]] ;;
    schedule) grep -q '^/api/schedule signed' "$TRACE" ;;
    disk-unknown-*)
      if [[ $want == 1 ]]; then
        [[ $output == *'BLOCKED at persistent state / HOLD'* ]]
      fi
      if [[ $name == disk-unknown-late-* || $want == 0 ]]; then
        [[ $(grep -c '^/status signed' "$TRACE") == 2 ]]
        grep -q '^/healthz anonymous' "$TRACE"
      else
        [[ $(cat "$TRACE") == $'inspect\nexec\n/status signed' ]]
      fi ;;
    hold|disk-hold|epoch|tasks|unknown|pools) ! grep -q '^/healthz' "$TRACE" || exit 1 ;;
  esac
  echo "PASS $name ${1:-} (exit $code)"
}

for mode in --check-drained --check-running; do
  for kind in pending null object string number boolean late-pending late-null; do
    check 1 "disk-unknown-$kind" "$mode" "$CID" "$IMAGE"
  done
  check 0 disk-unknown-empty "$mode" "$CID" "$IMAGE"
done
check 1 default
check 1 branch main
check 1 tarball --tarball "$sandbox/backup"
check 1 sync --no-build
check 1 rollback --rollback
check 1 bypass --force
check 1 abbreviated --check-running abc "$IMAGE"
check 1 wrong-image --check-drained "$CID" "sha256:$CID"
[[ $(cat "$TRACE") == inspect ]]
for name in absent mount empty short directory symlink corrupt denied hold disk-hold epoch tasks unknown pools open late; do
  check 1 "$name" --check-drained "$CID" "$IMAGE"
done
check 0 drained --check-drained "$CID" "$IMAGE"
[[ $(cat "$TRACE") == $'inspect\nexec\n/status signed\n/healthz anonymous\n/status signed' ]]
for name in public schedule shape activities late; do
  check 1 "$name" --check-running "$CID" "$IMAGE"
done
check 0 running --check-running "$CID" "$IMAGE"
[[ $(cat "$TRACE") == $'inspect\nexec\n/status signed\n/healthz anonymous\n/api/schedule anonymous\n/api/schedule signed\n/api/activities signed\n/status signed' ]]
: > "$sandbox/session"
check 1 no-session --check-running "$CID" "$IMAGE"
check 1 missing --check-backup "$sandbox/missing" "$sum"
check 1 mismatch --check-backup "$sandbox/backup" "$CID"
[[ ! -s $TRACE ]]
check 1 catalog --check-backup "$sandbox/backup" "$sum"
check 1 decode --check-backup "$sandbox/backup" "$sum"
check 0 backup --check-backup "$sandbox/backup" "$sum"
[[ $(cat "$TRACE") == $'--list\n--exit-on-error --file=/dev/null' ]]
powershell.exe -NoProfile -NonInteractive -File tests/check-preview.ps1 -Sandbox "$(cygpath -m "$sandbox")"
