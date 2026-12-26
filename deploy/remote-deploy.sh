#!/usr/bin/env bash
# Deliberately no deploy, stop, resume, migration or rollback mode.
set -euo pipefail

block() {
  printf 'BLOCKED: %s\nKeep maintenance in place. Never clear HOLD or locks. Follow deploy/README.md for drain, verified restore, offline migration and rollback fence.\n' "$1" >&2
  exit 1
}

case "${1:-}" in
  -h|--help)
    printf '%s\n' 'Checks only. No release or rollback.' \
      '--check-drained CONTAINER_ID IMAGE_ID' \
      '--check-running CONTAINER_ID IMAGE_ID < synthetic-session-token' \
      '--check-backup CUSTOM_DUMP SHA256' \
      'See deploy/README.md for mandatory manual steps.'
    exit 0 ;;
  --check-backup)
    [[ $# == 3 && $3 =~ ^[a-f0-9]{64}$ ]] || block 'Expected dump and approved SHA-256.'
    [[ -f $2 && ! -L $2 && -s $2 ]] || block 'Missing or unsafe backup.'
    sum=$(sha256sum < "$2") || block 'Backup read failed.'
    [[ ${sum%% *} == "$3" ]] || block 'Backup digest mismatch.'
    # Decode the complete archive, without a database connection or SQL execution.
    [[ $(head -c 5 < "$2") == PGDMP ]] || block 'Expected pg_dump -Fc.'
    pg_restore --list < "$2" >/dev/null 2>&1 || block 'Invalid archive catalog.'
    pg_restore --exit-on-error --file=/dev/null < "$2" 2>/dev/null || block 'Backup decode failed.'
    printf '%s\n' 'PASS backup digest and decode only. Isolated restore and data checks still required.'
    exit 0 ;;
  --check-running|--check-drained) ;;
  *) block 'Automatic deployment retired. Branch, tarball and no-build modes are disabled.' ;;
esac

[[ $# == 3 && $2 =~ ^[a-f0-9]{64}$ && $3 =~ ^sha256:[a-f0-9]{64}$ ]] ||
  block 'Require full container ID and pinned image ID.'
root=${APP_DIR:-/opt/footprint}
[[ $root =~ ^/[a-zA-Z0-9_./-]+$ ]] || block 'Invalid application root.'
# Select exactly the reviewed local container. Never print inspect JSON or env.
engine=(docker --host unix:///var/run/docker.sock)
fmt='{{.Id}} {{.Image}} {{.State.Running}} {{index .Config.Labels "com.docker.compose.service"}}{{range .Mounts}}{{if or (eq .Destination "/app/control") (eq .Destination "/app/data")}}{{printf "\n%s %s %s %t" .Destination .Source .Type .RW}}{{end}}{{end}}'
meta=$("${engine[@]}" inspect --type container --format "$fmt" "$2") || block 'Cannot inspect container.'
mapfile -t lines <<< "$meta"
[[ ${#lines[@]} == 3 && ${lines[0]} == "$2 $3 true footprint" ]] || block 'Wrong instance, image or mount count.'
for name in control data; do
  mount="/app/$name $root/runtime/$name bind true"
  [[ ${lines[1]} == "$mount" || ${lines[2]} == "$mount" ]] || block 'Persistent control/data bind mismatch.'
done

probe=$(cat -- "$(dirname -- "$0")/check-instance.js") || block 'Probe missing.'
[[ -n $probe ]] || block 'Empty probe.'
if [[ $1 == --check-drained ]]; then
  proof=$("${engine[@]}" exec "$2" node -e "$probe" drained) || block 'Drain verification failed.'
else
  [[ ! -t 0 ]] || block 'Supply a dedicated synthetic session on stdin.'
  proof=$("${engine[@]}" exec -i "$2" node -e "$probe" running) || block 'Authenticated readback failed.'
fi
[[ $proof == "verified ${1#--check-}" ]] || block 'Missing instance evidence.'
printf '%s\n' 'PASS instance check only. No traffic switch or release authorization.'
