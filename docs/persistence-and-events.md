# Persistence and event model

SQLite is the initial local store. Migrations are ordered, transactional, and recorded before the API begins accepting work. Foreign keys and WAL mode are enabled. Tables keep indexed lifecycle columns alongside complete validated JSON records so the kernel can query efficiently without losing contract fidelity.

The schema covers goals; tasks (dependency IDs are retained in each task contract JSON); agents and hierarchy; context pages and per-agent allocations; capability manifests and grants; approvals; artifacts; the current workspace row with an incrementing manifest version; verification results; and journal events. Context reads are audit events rather than a separate table. Useful artifact content is stored locally for the milestone behind an artifact-store interface.

## Journal

Every consequential operation appends a typed event with a monotonic sequence, stable ID, goal/agent correlation where relevant, timestamp, and structured payload. Database triggers reject event updates and deletes. SSE clients first replay events after their cursor and then subscribe to new events, which makes reconnects inspectable rather than lossy.

The journal records creation and compilation, all state changes, context allocation/fault/read activity, grants and invocations, approval requests/decisions, provider requests, artifact/workspace creation, verification, errors, cancellation, and completion. It is sufficient to explain a goal run, but the normalized tables remain the authoritative current state.

Application-level append-only enforcement does not protect against an administrator editing the database file offline. A future milestone should add a per-event hash chain, signed checkpoints, and an optional external witness.
