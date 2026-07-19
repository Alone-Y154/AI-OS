AetherOS Phase 1 — zero-effect alpha
====================================

This image proves the bootable operating-system experience. It is a
non-authoritative single-user alpha. The AI workflow uses only the built-in
deterministic model. Its IPC registry cannot perform authority-bearing file,
network, shell, package, deployment, generated-code, real approval, or remote
provider effects. Dry-run synthesis and approval simulation remain no-effect.

Do not store secrets in this alpha. Its public local socket is intentionally
accessible to desktop users because every permitted method is zero-effect.
Phase 1 does not claim Secure Boot, vTPM protection, disk encryption, verified
or A/B roots, trusted approvals, multi-user isolation, or security
certification.

Use the AetherOS session for the integrated Hub. Select the standard GNOME
session at GDM if Aether services fail. Closing the Hub does not stop GNOME or
the system services; it can be restarted from the applications menu or by
running `systemctl --user restart aether-hub.service`.
