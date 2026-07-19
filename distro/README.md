# Build and install AetherOS Phase 1

This directory contains the reproducible source definition for the first
bootable AetherOS alpha. It builds a GUID-partitioned Debian 13 (`trixie`) disk
from the reviewed `20260701T000000Z` Debian snapshot, installs GNOME/GDM and the
native Aether runtime, then emits raw and QCOW2 release bases.

Phase 1 is deliberately zero-effect. Its purpose is to prove that AetherOS is a
real bootable desktop distribution rather than a Chromium/localhost wrapper.

## Fast path: install a published image

When release artifacts are available, download these files together:

```text
aetheros-phase1-alpha.qcow2
SHA256SUMS
```

Verify the image before first launch.

Linux:

```bash
sha256sum --check SHA256SUMS --ignore-missing
bash ./distro/vm/launch.sh --image /path/to/aetheros-phase1-alpha.qcow2
```

Windows PowerShell:

```powershell
$expected = (Select-String 'aetheros-phase1-alpha.qcow2' .\SHA256SUMS).Line.Split(' ')[0]
$actual = (Get-FileHash .\aetheros-phase1-alpha.qcow2 -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actual -ne $expected) { throw 'AetherOS image checksum mismatch' }
.\distro\vm\Start-AetherOS.ps1 -Image .\aetheros-phase1-alpha.qcow2
```

The Phase 1 checksum detects accidental corruption; it is not a signature or a
trusted-release assertion.

## Build host

Build on x86-64 Debian 13 or an equivalent isolated Linux builder. Native
Windows cannot run mkosi. WSL2 may work when systemd and user namespaces are
enabled, but keep the source and mkosi workspace on the WSL ext4 filesystem;
building a Linux image directly on an NTFS-mounted checkout is unsupported.

Install dependencies on Debian 13:

```bash
sudo apt update
sudo apt install build-essential ca-certificates cargo curl debian-archive-keyring \
  debootstrap dosfstools e2fsprogs file libayatana-appindicator3-dev \
  libgtk-3-dev librsvg2-dev libssl-dev libwebkit2gtk-4.1-dev mtools ovmf patchelf pkg-config \
  pipx qemu-system-x86 qemu-utils rustc systemd-boot-efi systemd-ukify
pipx install 'git+https://github.com/systemd/mkosi.git@84af20892b61c8e177e391f997ded8b4cb5514f2'
pipx ensurepath
```

Node 22.12 or newer is also required to compile the repository. The guest does
not use Debian's older Node package: staging downloads Node 22.22.0 from the
official Node distribution and verifies its pinned SHA-256 first.

Release builds use Rust 1.85.0, as recorded with the other reviewed inputs in
`distro/build-inputs.lock`. Select that exact toolchain with `rustup` if the
builder distribution provides a different version.

Both Rust crates must contain reviewed `Cargo.lock` files. A maintainer creating
the initial locks runs `build-image.sh --update-locks`, reviews and commits the
locks, then repeats a clean build without that flag for release.

## Build

From the repository root:

```bash
bash ./distro/scripts/check-build-deps.sh
bash ./distro/scripts/check-phase1.sh
bash ./distro/scripts/build-image.sh
```

The build performs these steps:

1. Builds contracts, the deterministic daemon, Tauri/WebKitGTK Hub and minimal
   Rust IPC adapter.
2. Installs only production Node dependencies into a staged runtime.
3. Verifies that the Hub and IPC adapter are x86-64 Linux ELF binaries.
4. Builds the uncompressed raw UEFI disk with pinned mkosi 26 and Debian
   snapshot inputs.
5. Derives a QCOW2 base and validates it with `qemu-img check`.
6. Writes `distro/mkosi.output/SHA256SUMS`.

Outputs:

```text
distro/mkosi.output/aetheros-phase1-alpha.raw
distro/mkosi.output/aetheros-phase1-alpha.qcow2
distro/mkosi.output/SHA256SUMS
```

To reuse already-built Linux application binaries while iterating on image
configuration, use `build-image.sh --reuse-artifacts`. Staging still validates
every required artifact.

## Image contents

- Debian 13 minimal userspace, Linux kernel, systemd-boot and writable ext4
  root. Phase 1 does not yet implement verified, encrypted, or A/B roots.
- GDM, GNOME 48, GNOME Initial Setup and a distinct AetherOS Wayland session.
- Native Tauri/WebKitGTK Aether Hub; no Chromium kiosk and no host browser.
- Locked `aetherd` and `aether-ipcd` service identities.
- Private framed daemon socket and public zero-effect `SOCK_SEQPACKET` socket.
- Deterministic provider, reboot-persistent alpha state and standard GNOME
  fallback.

See `distro/vm/README.md` for launch, first-boot, reset and troubleshooting
instructions.
