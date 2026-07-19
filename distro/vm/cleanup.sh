#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
linux_state="$script_dir/.state/linux"
windows_state="$script_dir/.state/windows"
target="$linux_state"

case "${1:-}" in
  '') ;;
  --windows) target="$windows_state" ;;
  --all) target="$script_dir/.state" ;;
  -h | --help)
    printf 'Usage: cleanup.sh [--windows|--all]\n'
    exit 0
    ;;
  *) printf 'Unknown cleanup option: %s\n' "$1" >&2; exit 2 ;;
esac

case "$target" in
  "$linux_state" | "$windows_state" | "$script_dir/.state") ;;
  *) printf 'Refusing cleanup outside distro/vm/.state: %s\n' "$target" >&2; exit 1 ;;
esac

if [[ -d "$target" ]]; then
  rm -rf -- "$target"
  printf 'Removed disposable VM instance state at %s. This cannot be recovered by the launcher.\n' "$target"
else
  printf 'No VM instance state exists at %s.\n' "$target"
fi

