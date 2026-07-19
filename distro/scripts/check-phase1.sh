#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
distro_dir="$(cd -- "$script_dir/.." && pwd)"
repo_root="$(cd -- "$distro_dir/.." && pwd)"
failures=0

fail() {
  printf 'FAIL: %s\n' "$*" >&2
  failures=$((failures + 1))
}

require_file() {
  [[ -f "$distro_dir/$1" ]] || fail "missing distro/$1"
}

required_files=(
  mkosi.conf
  mkosi.version
  build-inputs.lock
  mkosi.postinst.chroot
  mkosi.repart/00-esp.conf
  mkosi.repart/10-root.conf
  scripts/build-image.sh
  scripts/stage-phase1.sh
  vm/launch.sh
  vm/Start-AetherOS.ps1
  mkosi.extra/usr/share/wayland-sessions/aetheros.desktop
  mkosi.extra/usr/lib/systemd/system/aetherd.service
  mkosi.extra/usr/lib/systemd/system/aether-ipcd.service
  mkosi.extra/usr/lib/systemd/system/aetheros-alpha.target
  mkosi.extra/usr/lib/systemd/user/aether-hub.service
)
for path in "${required_files[@]}"; do require_file "$path"; done
[[ -f "$repo_root/apps/desktop/src-tauri/Cargo.lock" ]] || fail 'missing desktop Cargo.lock'
[[ -f "$repo_root/packages/ipcd/Cargo.lock" ]] || fail 'missing IPC Cargo.lock'

for script in "$distro_dir"/scripts/*.sh "$distro_dir"/vm/*.sh; do
  bash -n "$script" || fail "shell syntax: ${script#$distro_dir/}"
done

grep -q '^Release=trixie$' "$distro_dir/mkosi.conf" || fail 'Debian release is not trixie'
grep -q '^Snapshot=20260701T000000Z$' "$distro_dir/mkosi.conf" || fail 'Debian snapshot is not locked'
grep -q '^RUST_VERSION=1.85.0$' "$distro_dir/build-inputs.lock" || fail 'Rust toolchain is not locked'
grep -q '^MKOSI_COMMIT=84af20892b61c8e177e391f997ded8b4cb5514f2$' "$distro_dir/build-inputs.lock" \
  || fail 'mkosi v26 source commit is not locked'
grep -q '^Format=disk$' "$distro_dir/mkosi.conf" || fail 'mkosi output is not a GPT disk image'
grep -q '^Bootable=yes$' "$distro_dir/mkosi.conf" || fail 'image is not configured bootable'
grep -q '^Type=esp$' "$distro_dir/mkosi.repart/00-esp.conf" || fail 'UEFI system partition is missing'
grep -q '^CopyFiles=/boot:/$' "$distro_dir/mkosi.repart/00-esp.conf" \
  || fail 'ESP does not copy bootloader content from /boot'
grep -q '^CopyFiles=/efi:/$' "$distro_dir/mkosi.repart/00-esp.conf" \
  || fail 'ESP does not copy bootloader content from /efi'
grep -q '^SizeMinBytes=23G$' "$distro_dir/mkosi.repart/10-root.conf" || fail 'writable root capacity is not fixed'
grep -q 'gnome-initial-setup' "$distro_dir/mkosi.conf" || fail 'first-boot owner creation is absent'
grep -q 'DefaultSession=aetheros.desktop' "$distro_dir/mkosi.extra/etc/gdm3/daemon.conf" \
  || fail 'AetherOS is not the GDM default session'
grep -q 'exec /usr/bin/gnome-session --session=gnome' "$distro_dir/mkosi.extra/usr/local/libexec/aetheros-session" \
  || fail 'AetherOS session does not retain GNOME fallback semantics'

grep -q '^User=aetherd$' "$distro_dir/mkosi.extra/usr/lib/systemd/system/aetherd.service" \
  || fail 'aetherd is not assigned its locked service identity'
grep -q '^User=aether-ipcd$' "$distro_dir/mkosi.extra/usr/lib/systemd/system/aether-ipcd.service" \
  || fail 'aether-ipcd is not assigned its locked service identity'
grep -q '^RuntimeDirectoryMode=0775$' "$distro_dir/mkosi.extra/usr/lib/systemd/system/aetherd.service" \
  || fail 'desktop users cannot traverse to the public alpha socket'
grep -q '^RuntimeDirectoryPreserve=yes$' "$distro_dir/mkosi.extra/usr/lib/systemd/system/aetherd.service" \
  || fail 'aetherd restart would unlink the still-running public IPC socket'
grep -q -- '--socket-mode 0666' "$distro_dir/mkosi.extra/usr/lib/systemd/system/aether-ipcd.service" \
  || fail 'the explicitly zero-effect public alpha socket mode is missing'
[[ "$(grep -R -l '^RestrictAddressFamilies=AF_UNIX$' "$distro_dir/mkosi.extra/usr/lib/systemd/system"/aether*.service | wc -l)" -eq 2 ]] \
  || fail 'alpha system services are not restricted to local Unix sockets'
grep -q 'AETHER_AUTHORITY=none' "$distro_dir/mkosi.postinst.chroot" \
  || fail 'image is not visibly labelled non-authoritative'
if grep -R -nE 'hostfwd=|AETHER_HOST=0\.0\.0\.0|chromium --kiosk|cloud-init|cloud-localds' \
  "$distro_dir/mkosi.conf" "$distro_dir/mkosi.extra" "$distro_dir/scripts" "$distro_dir/vm" \
  --exclude='README.md' --exclude='check-phase1.sh'; then
  fail 'obsolete browser/cloud-image/host-forwarding delivery configuration remains'
fi

if grep -R -nE 'RootPassword=|PasswordAuthentication=yes|NOPASSWD' \
  "$distro_dir/mkosi.conf" "$distro_dir/mkosi.extra"; then
  fail 'a default credential or passwordless administrative path is present'
fi

if ((failures)); then
  printf '%d Phase 1 distro validation failure(s).\n' "$failures" >&2
  exit 1
fi

printf 'Phase 1 distro static validation passed.\n'
