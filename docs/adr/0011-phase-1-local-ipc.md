# ADR 0011: Packaged Phase 1 uses an allowlisted local IPC path

**Status:** Accepted

The packaged Aether Hub must not depend on a loopback HTTP server. Its native
Tauri layer talks to `aether-ipcd` over a private Unix-domain
`SOCK_SEQPACKET` endpoint. `aether-ipcd` performs framing, version negotiation,
caller and quota checks, and method classification, then relays the accepted
request over a private framed channel to the TypeScript `aetherd` runtime.

Phase 1 exposes only the deterministic, zero-effect subset needed for health,
demo, goal, read-only projection, simulated approval, and event operations.
Unknown methods fail closed. Requests carry a protocol version and bounded
request identifier; frames, concurrent requests, and event batches are
bounded. There is no arbitrary path or method forwarding.

The existing HTTP/SSE server remains a clearly labeled developer transport.
It may bind only to loopback by default and is not installed, exposed, or used
by the Phase 1 image. Descriptor custody and authority-bearing capability
methods are intentionally absent from this alpha protocol.
