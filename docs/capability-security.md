# Capabilities, policy, and approvals

Capabilities are stable, machine-readable operations. Agents do not inherit the server process's ambient authority: a scheduler-issued, goal- and agent-scoped active grant is required before invocation.

## Risk model

The policy engine classifies local reads, reversible local writes, external reads, external writes, destructive actions, financial actions, credential access, production deployment, and privacy-sensitive access.

Safe local reads and bounded reversible writes may proceed automatically. The goal's approval mode, action allowlist, minimum risk, and the capability's own confirmation rule determine whether an available operation pauses. Unknown capabilities, expired or revoked grants, unavailable providers, and missing authority are denied.

## Approval boundary

An approval is tied to a specific goal, agent, capability version, requested action, normalized input, and expected effect. A pending request is reused only when those fields are identical; changed material input is rejected and must produce a distinct request. Decisions and expirations are timestamped and journaled. API clients cannot submit a decision without naming an existing pending request.

The demonstration's publication step uses the `external.publish` capability. The milestone does not implement an external publisher, so approval records consent but causes no network side effect.

## Enforcement sequence

```text
request → manifest lookup → active grant/scope check → policy evaluation
        → allow and invoke | create approval and pause | deny
        → journal outcome
```

Capability manifests carry JSON input/output schemas, but this milestone does not yet provide a generic schema-interpreting invocation dispatcher. The publication path is a dedicated, trusted, local no-side-effect simulator. File, network, deployment, and production entries are manifests or unavailable providers, not ambient operating authority.

Rollback metadata is descriptive unless a capability provider implements it. A `supportsRollback` flag must never be interpreted as proof that rollback succeeded.
