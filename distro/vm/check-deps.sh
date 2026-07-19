#!/usr/bin/env bash
set -euo pipefail

required=(qemu-img qemu-system-x86_64 sha256sum sed grep)
missing=()
for command_name in "${required[@]}"; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    missing+=("$command_name")
  fi
done

if ((${#missing[@]})); then
  printf 'Missing AetherOS VM commands: %s\n' "${missing[*]}" >&2
  printf 'On Debian 13: sudo apt install ovmf qemu-system-x86 qemu-utils\n' >&2
  exit 1
fi

if ! qemu-system-x86_64 -machine help 2>/dev/null | grep -q 'pc-q35-9.2'; then
  printf 'This alpha requires QEMU with the pc-q35-9.2 machine type (QEMU 9.2 or newer).\n' >&2
  exit 1
fi

printf 'AetherOS VM launch dependencies are available.\n'

