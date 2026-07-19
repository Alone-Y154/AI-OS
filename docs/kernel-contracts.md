# Kernel contracts

`packages/contracts` is the single hand-written source of truth. Runtime validation and TypeScript types are derived from the same Zod schemas. `contracts/generated` contains generated JSON Schema and must not be edited manually.

## Principal records

- `GoalContract`: intent, outcomes, constraints, criteria, approval/privacy/model policies, budget, status, and timestamps.
- `TaskNode`: objective, dependency IDs, output and verification contracts, state, and assigned agent.
- `AgentProcess`: parent links, task, model/context/capability allocations, budget, checkpoint, output/verification contracts, state, and lifecycle timestamps.
- `ContextPage`: semantic address, kind, summary, content reference, provenance, confidence, importance, privacy/access rules, relationships, hashes, versions, and access timestamps.
- `CapabilityManifest` and `CapabilityGrant`: schemas, permissions, risks, effects, confirmation, provider, availability, and agent-scoped authorization.
- `ApprovalRequest`: requested action, agent and goal links, inputs/effect/reason, risk, reversibility, capability, decision, and audit timestamps.
- `Artifact`: goal/agent provenance, version, content type, storage reference or content, verification status, and timestamp.
- `WorkspaceManifest`: trusted component instances, layout, bindings, actions, visibility, version, and timestamps.
- `VerificationResult`: check results, evidence, status, verifier identity, and timestamp.
- `JournalEvent`: monotonic sequence, typed event name, goal/agent links, payload, and timestamp.
- Synthesis contracts: `SynthesisRequest`, `SynthesisPlan`, `SynthesisWorkspace`, `SynthesisResult`, `SynthesisVerification`, and `InstallablePackage`.

## State machines

State transition tables are explicit allowlists. Invalid transitions return a typed conflict error and are not persisted.

Goal states: `draft → compiled → scheduled → running → awaiting_approval → verifying → completed`, with controlled failure/cancellation exits.

Agent states: `created → waiting|ready → running → awaiting_approval|verifying → completed`, with controlled blocked/failure/cancellation and retry paths.

State transitions and their journal events share a SQLite transaction, and live publication occurs only after commit. Some creation paths still persist the state record and journal record in consecutive autocommit operations; making every creation pair atomic is follow-up work. A transition is never silently ignored.

## Compatibility

Contract versions are additive within a milestone. Breaking changes require a migration, regenerated schemas, a desktop compatibility update, and an ADR when the semantic meaning changes.

`TaskGraph` is an aggregate invariant boundary: IDs and edges must be unique and in-graph, dependencies and parent relationships must be acyclic, and `depends_on` / `parent_of` edges must exactly project each node's dependency and parent fields. Agent-parent relationships currently remain cross-record runtime relationships rather than a corresponding aggregate `AgentGraph` contract.
