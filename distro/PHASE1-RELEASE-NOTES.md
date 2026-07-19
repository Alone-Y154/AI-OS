# AetherOS 0.1.0-alpha.1 — Phase 1 release notes

## Purpose

This source release establishes the implementation target for the bootable,
zero-effect AetherOS alpha. It replaces the previous Debian cloud-image/Chromium
kiosk delivery target with a Debian 13 GNOME image definition and native VM
launch flow. No prebuilt or boot-qualified disk artifact is included.

## Added

- Pinned Debian 13 snapshot and mkosi 26 disk-image definition.
- UEFI-bootable raw disk plus derived QCOW2 release-base pipeline.
- Distinct AetherOS GDM/Wayland session, GNOME fallback, wallpaper, icon and
  visible non-authoritative alpha labeling.
- GNOME Initial Setup instead of a baked username or password.
- Native Tauri/WebKitGTK Hub staging and application integration.
- Separate locked `aetherd` and `aether-ipcd` service identities.
- Private framed daemon socket and public, strictly zero-effect local
  `SOCK_SEQPACKET` endpoint.
- Pinned Node 22 runtime staging with checksum verification and production-only
  dependencies.
- Linux KVM launcher with TCG fallback.
- Windows WHPX launcher with TCG fallback.
- Read-only release bases, persistent per-host QCOW2 instance overlays and
  paired OVMF-variable state.
- Optional fully offline VM launch.
- Static checks that reject the removed browser-kiosk, cloud-init and host-port
  forwarding configuration.

## Removed

- Debian 12 generic-cloud image dependency.
- cloud-init payload injection and first-boot package installation.
- Openbox/Chromium kiosk session.
- Host-forwarded ports 4317 and 2222.
- Embedded diagnostic SSH key and passwordless sudo development account.
- Reliance on a host browser or host HTTP endpoint for the product experience.

## Security and scope

This alpha contains no authority-bearing external effects and is not a security
release. The public local socket is accessible to desktop users only because
its finite method registry excludes file, network, shell, package, deployment,
generated-code execution and real approval/provider effects. It permits local
alpha-state changes, the deterministic built-in model, dry-run synthesis and an
explicitly no-effect approval simulator. Do not store secrets in alpha state.

Not implemented or claimed: Secure Boot, vTPM protection, disk encryption,
verified/A-B roots, trusted approvals, session identity, multi-user isolation,
signed release artifacts, or VM security certification.

## Build-validation status

Configuration and launcher source can be checked with
`distro/scripts/check-phase1.sh`. A distributable release requires a clean
Debian 13 builder to compile both Rust binaries, run mkosi, validate both disk
formats, boot on QEMU/KVM and QEMU/WHPX, complete GNOME Initial Setup, exercise
the deterministic workflow, and confirm reboot persistence. Do not publish the
images until that acceptance run passes.
