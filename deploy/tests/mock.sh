#!/usr/bin/env bash
set -euo pipefail
case ${0##*/} in
  docker)
    [[ $1 == --host && $2 == unix:///var/run/docker.sock ]]
    shift 2
    if [[ $1 == inspect && $2 == --type && $3 == container && $4 == --format && $6 == "$CID" ]]; then
      echo inspect >> "$TRACE"
      [[ $SCENARIO != absent ]] || exit 1
      printf '%s %s true footprint\n' "$CID" "$IMAGE"
      echo '/app/data /opt/footprint/runtime/data bind true'
      if [[ $SCENARIO != mount ]]; then echo '/app/control /opt/footprint/runtime/control bind true'; fi
      exit 0
    fi
    if [[ $1 == exec ]]; then
      shift
      if [[ $1 == -i ]]; then shift; fi
      [[ $1 == "$CID" && $2 == node && $3 == -e && $# == 5 ]]
      echo exec >> "$TRACE"
      [[ $SCENARIO != empty ]] || exit 0
      exec node --require "$FIXTURE" -e "$4" "$5"
    fi ;;
  pg_restore)
    if [[ $* == --list || $* == '--exit-on-error --file=/dev/null' ]]; then
      echo "$*" >> "$TRACE"
      cat >/dev/null
      [[ $SCENARIO != catalog && ( $SCENARIO != decode || $1 == --list ) ]]
      exit 0
    fi ;;
esac
echo FORBIDDEN >> "$TRACE"
exit 99
