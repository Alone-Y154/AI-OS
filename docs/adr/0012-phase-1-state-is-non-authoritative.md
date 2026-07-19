# ADR 0012: Phase 1 state is non-authoritative and non-promotable

**Status:** Accepted

Phase 1 persists goals, events, artifacts, and workspace projections so the
bootable experience survives service and guest restarts. That database is an
alpha continuity store, not an authority ledger. The image and runtime must
label it non-authoritative and must not claim that it is protected by the
future trust architecture.

Enabling a future Authority Beta creates a fresh service-owned ledger and new
instance, owner, encryption, recovery, and trust material. Alpha grants,
approval decisions, receipts, verification authority, journal authority, and
completion status are discarded. Validated goals or artifacts may be imported
only as explicitly untrusted drafts or content.

The reset/export-import boundary prevents prototype state from being silently
upgraded into security evidence.
