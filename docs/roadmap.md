# Roadmap

## Implemented in the first milestone

- Typed goals, task graph, dynamic agent processes, and explicit state transitions
- SQLite persistence and append-only event journal
- Task-scoped semantic context allocation and deterministic page-fault resolution
- Capability grants, risk policy, and durable approval decisions
- Deterministic model provider and optional OpenAI Responses API adapter
- Versioned artifacts, deterministic verification, and verifier-gated completion
- Manifest-driven trusted-component workspace and live desktop event updates
- Dry-run synthesis contracts and implementation-plan artifact
- Phase 1 Debian 13/GNOME image source, native Hub, local Unix IPC, systemd services, and QEMU launchers
- Explicitly non-authoritative alpha continuity state and zero-authority-effect registry

## Phase 1 release qualification still required

- Clean Debian 13/mkosi 26 image build and raw/QCOW2 artifact checks
- QEMU/KVM and QEMU/WHPX boot, first-user, GNOME fallback, shutdown and reboot tests
- Deterministic workflow and persistence acceptance inside the installed guest
- Published checksums and release provenance; Phase 1 does not claim signed artifacts

## Designed, not yet implemented

- Package signing, isolated build sandbox, atomic install, and rollback
- Cryptographic event-journal integrity
- Authenticated multi-user isolation
- Independent model-based verification
- Production capability providers and transactional rollback

## Future experimental work

- Local model runtime; Anthropic and Google adapters
- Distributed agent execution and cross-device sessions
- WASM component runtime and microVM synthesis sandboxes
- A2A gateway; MCP host and server registry
- Signed AI-native package format and dynamic middleware generation
- Memory consolidation agents
- Hardware integration
- Atomic self-update and rollback

The next implementation milestone is the Authority Substrate: authenticated session identity, authoritative state separation, descriptor custody and trusted approvals. Real sandboxed local file capabilities follow only after those gates pass. Phase 1 alpha state must never be promoted into that authority domain.
