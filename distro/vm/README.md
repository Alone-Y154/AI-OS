# Run the AetherOS Phase 1 VM

Phase 1 boots as a separate x86-64 virtual computer: OVMF UEFI starts the
AetherOS disk, GDM creates or signs in the owner, GNOME opens, and the native
Aether Hub starts in the AetherOS session. The launcher never opens a host web
browser and never forwards the guest API or SSH to the host.

The canonical release base is immutable. On first launch, the scripts create a
small writable QCOW2 overlay and a private copy of the OVMF variables template
under `distro/vm/.state/<host>/`. Normal reboots retain that state.

## Windows 11 host

Install QEMU 9.2 or newer for Windows, including its OVMF/EDK2 firmware files.
Enable Windows Hypervisor Platform for WHPX acceleration. From PowerShell:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\distro\vm\Start-AetherOS.ps1
```

The launcher prefers WHPX and lets QEMU fall back to TCG. If the image is not
under `distro/mkosi.output`, pass a release artifact explicitly:

```powershell
.\distro\vm\Start-AetherOS.ps1 -Image 'D:\Images\aetheros-phase1-alpha.qcow2'
```

Useful options are `-MemoryMB 12288`, `-CPUs 6`, `-Offline`, and
`-ResetInstance`. The last option permanently discards only the Windows VM's
writable overlay and firmware-variable state; it does not delete the release
image.

## Linux host

Install QEMU and OVMF. On Debian 13:

```bash
sudo apt install ovmf qemu-system-x86 qemu-utils
bash ./distro/vm/check-deps.sh
bash ./distro/vm/launch.sh
```

KVM is selected when `/dev/kvm` is usable; otherwise the launcher uses TCG.
Pass `--image /path/to/image.raw` to use a raw base, `--offline` to remove the
guest NIC, or `--reset-instance` to discard only the Linux instance state.

## First boot

1. Let GNOME Initial Setup create the owner account; no password is baked into
   the image.
2. Sign in. `AetherOS (Phase 1 Alpha)` is the default GDM session.
3. Aether Hub starts automatically and connects to the local zero-effect IPC
   service.
4. Use GNOME's system menu to restart or shut down.

The standard `GNOME` session remains available from GDM's session selector.
Closing Aether Hub does not shut down GNOME or the background daemon. Reopen it
from the application grid, or run:

```bash
systemctl --user restart aether-hub.service
```

## Networking and privacy

Default networking is QEMU user-mode NAT for ordinary guest outbound access.
There are no `hostfwd` rules, no SSH service, and no dependency on a host HTTP
server. Use the offline option to start with no virtual NIC.

This is a non-authoritative, single-user, zero-effect alpha. Do not store
secrets in it. It does not claim Secure Boot, vTPM protection, disk encryption,
verified/A-B roots, trusted approvals, multi-user isolation, or security
certification.

## Troubleshooting

- **No image found:** build from source as described in `distro/README.md`, or
  pass `--image` / `-Image`.
- **No OVMF pair:** install the host OVMF package or pass a matching code and
  variables template with `AETHER_OVMF_CODE` and `AETHER_OVMF_VARS` on Linux,
  or `-OvmfCode` and `-OvmfVars` on Windows.
- **Base changed:** use the reset-instance option. An overlay must never be
  silently attached to a different release base.
- **Hub fails:** choose standard GNOME, then inspect
  `systemctl --user status aether-hub.service` and
  `systemctl status aetherd.service aether-ipcd.service`.
