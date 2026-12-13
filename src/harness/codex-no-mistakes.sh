#!/bin/sh
# The installed launcher owns dispatch to native and package-only commands.
# Restore its PATH so the wrapper cannot invoke itself.
export PATH="${CODE_REVIEWER_ORIGINAL_PATH?}"
importers=false
for arg do
  case "$arg" in
    --) break ;;
    --timeout|--timeout=*|--profile|--profile=*|--invocation-timeout-ms|--invocation-timeout-ms=*) exec "$CODE_REVIEWER_LAUNCHER" "$@" ;;
    # Other global options are flags or take numeric values.
    -*|[0-9]*) continue ;;
    importers) importers=true ;;
    *) if [ "$importers" = false ]; then exec "$CODE_REVIEWER_LAUNCHER" "$@"; fi ;;
  esac
done
if [ "$importers" = true ]; then
  # wait-timeout panics in Codex's offline Linux sandbox. Bound the query externally.
  export XDG_CACHE_HOME="${CODE_REVIEWER_CACHE_HOME?}"
  export NO_MISTAKES_LOCK_DIR="$XDG_CACHE_HOME/no-mistakes"
  exec timeout 30s "$CODE_REVIEWER_LAUNCHER" --timeout 0 "$@"
fi
exec "$CODE_REVIEWER_LAUNCHER" "$@"
