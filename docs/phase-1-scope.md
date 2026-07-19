# Phase 1 scope: bootable zero-effect alpha

Phase 1 proves that AetherOS is a bootable Linux distribution rather than a
browser-hosted product. It is deliberately non-authoritative.

## Included

- A pinned Debian 13 x86-64 image built with mkosi
- GNOME, GDM, Wayland, GNOME Initial Setup, and a standard GNOME fallback
- A distinct AetherOS session with system-wide Aether Hub autostart
- The existing React interface packaged as a Tauri/WebKitGTK application
- A non-root TypeScript `aetherd` service
- A minimal Rust `aether-ipcd` transport with a finite zero-effect method set
- A private packaged-runtime Unix-socket path with no HTTP dependency
- Deterministic goal/demo execution and explicitly simulated approval handling
- Alpha continuity state across service and guest restarts
- Linux QEMU/KVM and Windows QEMU/WHPX launch profiles, with TCG fallback

## Explicitly excluded

- Authority-bearing file, network, shell, package, or deployment effects
- Descriptor custody and staged file commits
- Trusted-VT approvals, PAM/FIDO2 action assertions, or security claims
- Secure Boot, TPM-backed identity, LUKS authority state, A/B updates, or verity
- Local-model performance qualification
- Installer ISO, physical-hardware support, or non-QEMU certification
- Generated-code execution, installation, or base-system self-modification

## Trust statement

The Phase 1 database is an untrusted alpha continuity store. It may demonstrate
persisted state machines and deterministic verification, but its approvals,
receipts, journal, verification results, and completion records are not future
security evidence. Authority Beta starts with a fresh ledger and trust domain.

Model output remains advisory. Only the deterministic verifier service may
transition a goal to `completed`, and only after all mandatory machine-checkable
requirements and simulated Phase 1 approval conditions pass.
