# Architecture

## Boundary

AetherOS is a local cognitive control plane above Linux. It does not replace the Linux kernel and it is not a distributed agent platform. The same trusted React projection has two delivery modes: loopback HTTP/SSE for development and a packaged Tauri/WebKitGTK application for the Phase 1 Debian/GNOME image.

The cognitive kernel is a strict TypeScript modular monolith on Node 22.12+. Rust is confined to the native Tauri bridge and the small Linux `SOCK_SEQPACKET` proxy. This is recorded in ADRs 0002 and 0011; model, scheduler, policy, verifier, persistence, and domain code remain vendor-neutral TypeScript.

```mermaid
flowchart LR
  W["Bundled Aether Hub webview"] --> T["Typed Tauri command"]
  T --> S["Unix SOCK_SEQPACKET"]
  S --> I["aether-ipcd"]
  I --> P["Private framed Unix socket"]
  P --> D["aetherd"]
  D --> A[("Non-authoritative alpha SQLite")]
```

The production path has no HTTP listener or network fallback. Phase 1 permits local continuity-state mutations, deterministic workflow execution, dry-run synthesis, and no-effect approval simulation. It exposes no authority-bearing file, network, shell, package, deployment, generated-code, real-approval, or remote-provider operation.

```mermaid
flowchart LR
  U["Human goal"] --> UI["Trusted desktop shell"]
  UI --> API["Kernel API"]
  API --> GC["Goal compiler"]
  GC --> DB[("SQLite")]
  GC --> S["Agent scheduler"]
  S --> MMU["Context MMU"]
  S --> CK["Capability + policy kernel"]
  S --> MF["Model fabric"]
  S --> AS["Artifact store"]
  CK --> A["Approval queue"]
  AS --> V["Verifier"]
  V --> C["Goal completion transition"]
  API --> SSE["Append-only event stream"]
  SSE --> UI
  DB --- J["Event journal"]
```

## Modules

- **Contracts** — authoritative Zod schemas and inferred TypeScript types; JSON Schema is generated into `contracts/generated`.
- **Persistence** — migrations and narrow repositories over SQLite. JSON columns preserve typed documents while indexed columns support filtering.
- **Event journal** — append-only audit records and per-goal replay/SSE publication.
- **Goal compiler** — validates intent and creates the goal contract, tasks, dependencies, completion criteria, and initial workspace.
- **Agent scheduler** — validates state transitions, starts dependency-ready tasks concurrently, checkpoints work, pauses at approvals, and hands results to verification.
- **Context MMU** — allocates summaries/pointers, resolves semantic page faults, enforces access policy, and journals reads.
- **Capability/policy kernel** — applies deny-by-default grants and converts risky invocations into approval requests.
- **Model fabric** — provider-neutral completion interface, deterministic offline provider, and optional OpenAI Responses API adapter.
- **Artifact store** — addressable, versioned outputs with producer and goal provenance.
- **Interface composer** — emits a typed workspace manifest whose component types come from a trusted registry.
- **Verifier** — deterministic independent checks for artifacts, state, permission/approval, provenance, and completion criteria. Model-based assessment is advisory only; the deterministic verifier service is the sole authority for a `completed` transition and requires every mandatory machine-verifiable check and approval requirement to pass.

## Primary flow

1. `POST /v1/goals` validates and persists a draft contract.
2. Compilation persists a trusted, typed task graph and task-scoped hierarchical agents. The first milestone uses a fixed launch-planning template; the model's Goal Contract proposal is advisory and authority-bearing fields are restored from kernel state.
3. Run transitions the already-materialized agents and goal through scheduled/running states.
4. Ready agents receive bounded context summaries and capability grants.
5. The scheduler records transitions and artifacts. At least one task deliberately resolves missing context through the MMU page-fault path.
6. An external publication capability is evaluated as an external write and becomes a durable approval request; no publication occurs.
7. Approval or rejection resolves the demonstration gate. Approval records a correlated no-side-effect simulator invocation; rejection records that no invocation occurred. Neither path contacts an external publisher.
8. The composer updates the goal workspace from current persisted state.
9. The verifier evaluates required artifacts and invariants. Only it can authorize the final completed transition.

## Trust boundaries

The webview/browser surface, natural-language input, context content, provider output, and generated manifests are untrusted. Schemas, state machines, repositories, policy decisions, capability implementations, trusted component registry, and verifier are trusted kernel code. For the VM target, the host, QEMU, firmware, display, input and storage backend are also trusted. See [threat-model.md](threat-model.md).

The compiler is intentionally narrow in this milestone: arbitrary natural-language goals reuse the launch-plan task template. General goal decomposition is future work and must not move policy, identity, budgets, or state authority into a model adapter.
