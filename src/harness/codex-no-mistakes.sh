#!/bin/sh
# Restore the caller's search path before looking up the real CLI.
export PATH="${CODE_REVIEWER_ORIGINAL_PATH?}"
if [ "$1" = importers ]; then
  for arg do
    case "$arg" in
      --timeout|--timeout=*|--profile|--profile=*|--invocation-timeout-ms|--invocation-timeout-ms=*) exec no-mistakes "$@" ;;
    esac
  done
  # wait-timeout panics in Codex's offline Linux sandbox. Bound the query externally.
  export XDG_CACHE_HOME="${CODE_REVIEWER_CACHE_HOME?}"
  exec timeout 30s no-mistakes "$@" --timeout 0
fi
exec no-mistakes "$@"
