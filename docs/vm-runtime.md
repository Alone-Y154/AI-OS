# Phase 1 VM runtime

The certified design target is QEMU x86-64 with a pinned `pc-q35-9.2` machine. The source definition under `distro/` builds a UEFI-bootable Debian 13 disk with GDM, GNOME, a distinct AetherOS session, the native Tauri/WebKitGTK Hub, systemd-managed Aether services and reboot-persistent alpha state.

```text
host launcher
→ QEMU + OVMF
→ systemd-boot + Linux
→ systemd + GDM
→ AetherOS GNOME session
→ native Aether Hub
```

The release base is immutable during normal use. Linux and Windows launchers derive a per-host QCOW2 overlay and pair it with a copied OVMF variables file. Reset removes only that instance state. The launch profile forwards no ports, installs no SSH path, injects no credentials, and can omit the virtual network device entirely.

Inside the guest, `aetherd.service` owns the private daemon socket and `/var/lib/aetheros-alpha`. `aether-ipcd.service` exposes only the finite Phase 1 registry over a local `SOCK_SEQPACKET` endpoint. The Hub connects through a typed Tauri command. Browser HTTP/SSE remains a developer-only mode and is not required by the installed OS.

## Acceptance gate

This Windows implementation workstation has no Linux/mkosi/QEMU environment, so no disk artifact was built or booted here. A release artifact is accepted only after a clean Debian 13 builder completes all of the following:

1. `npm ci` and `npm run check` pass.
2. Both locked Rust crates compile as x86-64 Linux ELF binaries.
3. mkosi 26 builds the raw UEFI disk from the pinned Debian snapshot.
4. `qemu-img check` passes for the derived QCOW2 base.
5. KVM and WHPX boots reach GDM and GNOME Initial Setup.
6. The AetherOS and standard GNOME sessions both start successfully.
7. The deterministic workflow completes through the no-effect approval simulator.
8. Closing/reopening Hub leaves GNOME and background services usable.
9. Guest reboot preserves the alpha workspace in the instance overlay.
10. Offline launch exposes no network device and no host-forwarded port exists.

Until this matrix passes, the repository contains a complete image source target—not a qualified downloadable OS artifact. Build and install commands are in [the Phase 1 installation guide](../distro/README.md); host-specific operation is in [the VM launcher guide](../distro/vm/README.md).
