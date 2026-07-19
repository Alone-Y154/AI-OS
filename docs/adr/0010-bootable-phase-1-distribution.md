# ADR 0010: Phase 1 is a bootable Debian and GNOME distribution

**Status:** Accepted

Phase 1 replaces the Chromium/Openbox development-VM experience with a real
Debian 13 guest that boots through systemd and GDM into a distinct AetherOS
GNOME session. Aether Hub is installed as a Tauri/WebKitGTK desktop
application. Standard GNOME remains available as a fallback session, and the
guest remains usable if Aether services stop.

The first delivery format is a QEMU x86-64 appliance. Linux KVM and Windows
WHPX are separate tested launch profiles; TCG is a development fallback. The
project does not claim compatibility with every hypervisor. Phase 1 does not
add a custom kernel, fork GNOME Shell, or require an installer ISO.

This is an alpha product boundary, not a security certification. Secure Boot,
virtual-TPM trust, encrypted authority state, A/B updates, descriptor-backed
effects, trusted approvals, and local-model qualification remain later gates.
