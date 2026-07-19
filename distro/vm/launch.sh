#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
output_dir="$(cd -- "$script_dir/.." && pwd)/mkosi.output"
state_dir="$script_dir/.state/linux"
image_path=""
memory_mb=8192
cpus=4
offline=no
headless=no
reset_instance=no

usage() {
  cat <<'EOF'
Usage: launch.sh [options]

Options:
  --image PATH       Raw or QCOW2 release base (auto-detected by default)
  --memory MB        Guest memory in MiB (default: 8192)
  --cpus COUNT       Virtual CPUs (default: 4)
  --offline          Launch without a virtual network device
  --headless         Disable the graphical display (diagnostics only)
  --reset-instance   Delete only this launcher's writable VM overlay and UEFI vars
  -h, --help         Show this help

The release base is never modified. Reboot-persistent changes live in
distro/vm/.state/linux/aetheros-phase1-instance.qcow2.
EOF
}

while (($#)); do
  case "$1" in
    --image)
      [[ $# -ge 2 ]] || { printf '%s requires a path.\n' "$1" >&2; exit 2; }
      image_path="$2"
      shift
      ;;
    --memory)
      [[ $# -ge 2 ]] || { printf '%s requires MiB.\n' "$1" >&2; exit 2; }
      memory_mb="$2"
      shift
      ;;
    --cpus)
      [[ $# -ge 2 ]] || { printf '%s requires a count.\n' "$1" >&2; exit 2; }
      cpus="$2"
      shift
      ;;
    --offline) offline=yes ;;
    --headless) headless=yes ;;
    --reset-instance) reset_instance=yes ;;
    -h | --help) usage; exit 0 ;;
    *) printf 'Unknown launch option: %s\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

[[ "$memory_mb" =~ ^[0-9]+$ ]] && ((memory_mb >= 4096)) \
  || { printf 'Guest memory must be an integer of at least 4096 MiB.\n' >&2; exit 2; }
[[ "$cpus" =~ ^[0-9]+$ ]] && ((cpus >= 2 && cpus <= 64)) \
  || { printf 'Virtual CPU count must be an integer from 2 through 64.\n' >&2; exit 2; }

bash "$script_dir/check-deps.sh"

if [[ -z "$image_path" ]]; then
  if [[ -f "$output_dir/aetheros-phase1-alpha.qcow2" ]]; then
    image_path="$output_dir/aetheros-phase1-alpha.qcow2"
  elif [[ -f "$output_dir/aetheros-phase1-alpha.raw" ]]; then
    image_path="$output_dir/aetheros-phase1-alpha.raw"
  else
    printf 'No Phase 1 image found under %s. Build it first or pass --image.\n' "$output_dir" >&2
    exit 1
  fi
fi

if [[ ! -f "$image_path" ]]; then
  printf 'Image does not exist: %s\n' "$image_path" >&2
  exit 1
fi
image_path="$(readlink -f -- "$image_path")"

reject_qemu_option_path() {
  local label="$1" path="$2"
  if [[ "$path" == *','* || "$path" == *$'\n'* || "$path" == *$'\r'* ]]; then
    printf '%s contains a comma or line break, which cannot be represented safely in the Phase 1 QEMU drive syntax: %s\n' \
      "$label" "$path" >&2
    exit 1
  fi
}
reject_qemu_option_path 'Release image path' "$image_path"

expected_state_dir="$script_dir/.state/linux"
if [[ "$state_dir" != "$expected_state_dir" ]]; then
  printf 'Refusing to use unexpected VM state directory: %s\n' "$state_dir" >&2
  exit 1
fi
if [[ "$reset_instance" == yes && -d "$state_dir" ]]; then
  rm -rf -- "$state_dir"
  printf 'Removed the Linux launcher instance overlay and UEFI variable state.\n'
fi
mkdir -p -- "$state_dir"

image_format="$(qemu-img info --output=json "$image_path" \
  | sed -nE 's/.*"format"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' \
  | head -n 1)"
case "$image_format" in
  raw | qcow2) ;;
  *) printf 'Only raw and QCOW2 bases are supported (found %s).\n' "${image_format:-unknown}" >&2; exit 1 ;;
esac

printf 'Hashing the immutable release base...\n'
base_sha256="$(sha256sum "$image_path" | sed 's/[[:space:]].*$//')"
base_path_record="$state_dir/base.path"
base_hash_record="$state_dir/base.sha256"
if [[ -f "$base_path_record" || -f "$base_hash_record" ]]; then
  recorded_path="$(cat -- "$base_path_record" 2>/dev/null || true)"
  recorded_hash="$(cat -- "$base_hash_record" 2>/dev/null || true)"
  if [[ "$recorded_path" != "$image_path" || "$recorded_hash" != "$base_sha256" ]]; then
    printf 'The release base differs from the one bound to this writable instance.\n' >&2
    printf 'Run again with --reset-instance to discard only the old instance state.\n' >&2
    exit 1
  fi
else
  printf '%s\n' "$image_path" >"$base_path_record"
  printf '%s\n' "$base_sha256" >"$base_hash_record"
fi

overlay="$state_dir/aetheros-phase1-instance.qcow2"
if [[ ! -f "$overlay" ]]; then
  qemu-img create -f qcow2 -F "$image_format" -b "$image_path" "$overlay"
fi
qemu-img check -q -f qcow2 "$overlay"

find_firmware_pair() {
  local code vars
  if [[ -n "${AETHER_OVMF_CODE:-}" || -n "${AETHER_OVMF_VARS:-}" ]]; then
    if [[ -z "${AETHER_OVMF_CODE:-}" || -z "${AETHER_OVMF_VARS:-}" ]]; then
      printf 'Set both AETHER_OVMF_CODE and AETHER_OVMF_VARS.\n' >&2
      return 1
    fi
    [[ -f "$AETHER_OVMF_CODE" && -f "$AETHER_OVMF_VARS" ]] || return 1
    printf '%s\n%s\n' "$AETHER_OVMF_CODE" "$AETHER_OVMF_VARS"
    return 0
  fi

  while IFS='|' read -r code vars; do
    if [[ -f "$code" && -f "$vars" ]]; then
      printf '%s\n%s\n' "$code" "$vars"
      return 0
    fi
  done <<'EOF'
/usr/share/OVMF/OVMF_CODE_4M.fd|/usr/share/OVMF/OVMF_VARS_4M.fd
/usr/share/OVMF/OVMF_CODE.fd|/usr/share/OVMF/OVMF_VARS.fd
/usr/share/edk2/ovmf/OVMF_CODE.fd|/usr/share/edk2/ovmf/OVMF_VARS.fd
/usr/share/edk2/x64/OVMF_CODE.fd|/usr/share/edk2/x64/OVMF_VARS.fd
EOF
  return 1
}

firmware_output="$(find_firmware_pair)" || {
  printf 'Unable to find a matching OVMF code/variables pair. Install ovmf or set AETHER_OVMF_CODE and AETHER_OVMF_VARS.\n' >&2
  exit 1
}
mapfile -t firmware_pair <<<"$firmware_output"
if ((${#firmware_pair[@]} != 2)); then
  printf 'Firmware discovery returned an invalid OVMF pair.\n' >&2
  exit 1
fi
ovmf_code="$(readlink -f -- "${firmware_pair[0]}")"
ovmf_vars_template="$(readlink -f -- "${firmware_pair[1]}")"
ovmf_vars="$state_dir/OVMF_VARS.fd"
reject_qemu_option_path 'OVMF code path' "$ovmf_code"
reject_qemu_option_path 'OVMF variables-template path' "$ovmf_vars_template"
reject_qemu_option_path 'Writable overlay path' "$overlay"
reject_qemu_option_path 'Writable OVMF variables path' "$ovmf_vars"
firmware_record="$state_dir/firmware.sha256"
firmware_hash="$(sha256sum "$ovmf_code" "$ovmf_vars_template" | sha256sum | sed 's/[[:space:]].*$//')"
if [[ -f "$firmware_record" && "$(cat -- "$firmware_record")" != "$firmware_hash" ]]; then
  printf 'OVMF changed for this instance. Use --reset-instance so firmware variables remain paired.\n' >&2
  exit 1
fi
if [[ -f "$ovmf_vars" && ! -f "$firmware_record" ]]; then
  printf 'This instance has unbound OVMF variable state. Use --reset-instance to recreate it safely.\n' >&2
  exit 1
fi
if [[ ! -f "$ovmf_vars" ]]; then
  cp -- "$ovmf_vars_template" "$ovmf_vars"
  printf '%s\n' "$firmware_hash" >"$firmware_record"
fi

accel_args=(-accel tcg,thread=multi -cpu max)
accel_label=TCG
if [[ -r /dev/kvm && -w /dev/kvm ]] && qemu-system-x86_64 -accel help 2>/dev/null | grep -q '^kvm$'; then
  accel_args=(-accel kvm -cpu host)
  accel_label=KVM
fi

display_args=(-display gtk,gl=off)
if [[ "$headless" == yes ]]; then display_args=(-display none); fi
network_args=(-nic user,model=virtio-net-pci)
if [[ "$offline" == yes ]]; then network_args=(-nic none); fi

printf 'Starting AetherOS Phase 1 with %s acceleration. No host ports are forwarded.\n' "$accel_label"
printf 'Shut down from GNOME. The release base remains read-only; instance changes persist in %s.\n' "$overlay"

exec qemu-system-x86_64 \
  -name 'AetherOS Phase 1 Alpha' \
  -machine pc-q35-9.2 \
  "${accel_args[@]}" \
  -smp "$cpus" \
  -m "$memory_mb" \
  -drive "if=pflash,format=raw,unit=0,readonly=on,file=$ovmf_code" \
  -drive "if=pflash,format=raw,unit=1,file=$ovmf_vars" \
  -drive "if=virtio,format=qcow2,discard=unmap,detect-zeroes=unmap,file=$overlay" \
  -device virtio-vga \
  -device qemu-xhci \
  -device usb-tablet \
  -device virtio-rng-pci \
  -device ich9-intel-hda \
  -device hda-duplex \
  "${display_args[@]}" \
  "${network_args[@]}" \
  -monitor stdio
