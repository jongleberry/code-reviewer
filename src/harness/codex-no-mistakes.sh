#!/usr/bin/env bash
# Restore the launcher's PATH so the wrapper cannot invoke itself.
export PATH="${CODE_REVIEWER_ORIGINAL_PATH?}"
export XDG_CACHE_HOME="${CODE_REVIEWER_CACHE_HOME?}"
export NO_MISTAKES_LOCK_DIR="$XDG_CACHE_HOME/no-mistakes"

# wait-timeout panics in Codex's offline Linux sandbox. Move the deadline
# outside the launcher, leaving dispatch and arguments after -- to it.
args=()
ci=false
seconds=
ms=
lock=
while (( $# )); do
  flag=${1%%=*}
  case $flag in
    --) break ;;
    --lock-timeout|--timeout|--profile|--invocation-timeout-ms)
      if [[ $1 == *=* ]]; then
        value=${1#*=}
      else
        shift
        value=$1
      fi
      case $flag in
        --profile)
          [[ $value == ci ]] || { echo "Expected --profile ci" >&2; exit 2; }
          ci=true ;;
        --lock-timeout|--timeout|--invocation-timeout-ms)
          [[ $value =~ ^[0-9]+$ ]] || { echo "Expected digits for $flag" >&2; exit 2; }
          if [[ $flag == --lock-timeout ]]; then
            lock=$value
          elif [[ $flag == --timeout ]]; then
            seconds=$value
          else
            [[ $value =~ [1-9] ]] || { echo "Expected positive milliseconds" >&2; exit 2; }
            ms=$value
          fi ;;
      esac
      shift
      continue ;;
  esac
  args+=("$1")
  shift
done
# The native ci profile overrides all three explicit limits.
if $ci; then
  seconds=0
  ms=
  lock=0
fi
if [[ -n $lock ]]; then
  args=(--lock-timeout "$lock" "${args[@]}")
fi
# When both limits are explicit, the first to expire wins. Zero disables --timeout.
duration=${seconds:-30}
if [[ -n $ms ]]; then
  while (( ${#ms} < 4 )); do ms=0$ms; done
  if [[ ! $seconds =~ [1-9] ]] || (( 10#${ms:0:-3} < 10#$seconds )); then
    duration=${ms:0:-3}.${ms: -3}
  fi
fi
exec timeout "${duration}s" "$CODE_REVIEWER_LAUNCHER" --timeout 0 "${args[@]}" "$@"
