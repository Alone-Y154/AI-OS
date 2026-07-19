#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
distro_dir="$(cd -- "$script_dir/.." && pwd)"
# shellcheck source=../build-inputs.lock
source "$distro_dir/build-inputs.lock"
output_dir="$distro_dir/mkosi.output"
raw_image="$output_dir/aetheros-phase1-alpha.raw"
qcow2_image="$output_dir/aetheros-phase1-alpha.qcow2"

stage_args=()
while (($#)); do
  case "$1" in
    --reuse-artifacts) stage_args+=(--no-build) ;;
    --update-locks) stage_args+=(--update-locks) ;;
    -h | --help)
      cat <<'EOF'
Usage: build-image.sh [--reuse-artifacts] [--update-locks]

Build the pinned Debian 13 Phase 1 raw disk image and a derived QCOW2 base.
--reuse-artifacts skips application compilation but still validates/stages it.
--update-locks generates Rust locks and stops so a maintainer can review them.
EOF
      exit 0
      ;;
    *)
      printf 'Unknown image-build option: %s\n' "$1" >&2
      exit 2
      ;;
  esac
  shift
done

bash "$script_dir/check-build-deps.sh"
bash "$script_dir/stage-phase1.sh" "${stage_args[@]}"

mkdir -p -- "$output_dir"
chmod 0755 "$distro_dir/mkosi.postinst.chroot"
printf 'Building the pinned AetherOS Phase 1 raw disk image...\n'
SOURCE_DATE_EPOCH="$SOURCE_DATE_EPOCH" mkosi --directory="$distro_dir" --force build

if [[ ! -f "$raw_image" ]]; then
  printf 'mkosi completed without producing the expected image: %s\n' "$raw_image" >&2
  exit 1
fi

qcow2_temp="$qcow2_image.part"
rm -f -- "$qcow2_temp"
qemu-img convert -p -f raw -O qcow2 -o compat=1.1,lazy_refcounts=on \
  "$raw_image" "$qcow2_temp"
qemu-img check -f qcow2 "$qcow2_temp"
mv -- "$qcow2_temp" "$qcow2_image"

(
  cd -- "$output_dir"
  sha256sum \
    "$(basename -- "$raw_image")" \
    "$(basename -- "$qcow2_image")" \
    >SHA256SUMS
)

printf '\nBuilt Phase 1 artifacts:\n  %s\n  %s\n  %s\n' \
  "$raw_image" "$qcow2_image" "$output_dir/SHA256SUMS"
printf 'These are unsigned, non-authoritative alpha artifacts; no security-certification claim is made.\n'
