# ADR 0007: Append-only event journal

**Status:** Accepted

Consequential kernel activity is recorded as immutable application-level events with monotonic ordering. The journal supports inspection, SSE delivery, and partial replay. Cryptographic tamper evidence is deferred and documented as a residual risk.
