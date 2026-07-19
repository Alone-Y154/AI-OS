# AetherOS

AetherOS is an AI-native operating environment where a person states a goal and the system compiles it into a typed contract, a dependency graph, scoped agent processes, semantic context allocations, capability grants, a dynamic workspace, artifacts, and a verified outcome. Linux remains the deterministic substrate; AetherOS is the local cognitive control plane above it.

This repository contains the first complete vertical slice: **Goal → Agents → Semantic Memory → Dynamic Workspace → Verification**. It is a product foundation, not a static dashboard. The built-in flow persists real domain records, runs explicit state machines, resolves a semantic page fault, simulates an approval-gated external action without performing it, and gates completion through deterministic verification.

Phase 1 also contains the source definition for a bootable Debian 13/GNOME AetherOS image. In that image, Aether Hub is a native Tauri/WebKitGTK application connected to local system services; Chrome, localhost HTTP, cloud-init and host-port forwarding are not part of the product runtime. The image recipe and launchers are implemented, but no release image is included in this checkout and VM boot qualification still has to run on a Debian builder with QEMU.

## What works

- Natural-language goal creation and typed persisted goal contracts
- Compiled task dependencies and dynamically materialized hierarchical agents
- Agent-scoped context allocations, semantic page-fault resolution, and access events
- Versioned capability manifests, grants, risk policy, and durable approve/reject decisions
- Concurrent dependency-aware scheduling with explicit goal/agent states
- Addressable artifacts and deterministic completion verification
- Versioned workspace manifests rendered by a trusted React component registry
- Live development events over Server-Sent Events and cursor-polled packaged events over typed local IPC
- Deterministic offline model provider and optional OpenAI Responses API adapter
- Dry-run software-synthesis request/plan artifact path
- SQLite migrations and local state persistence
- Debian 13/GNOME boot-image recipe, native Hub wrapper, systemd services, and QEMU launchers
- Reboot-persistent, explicitly non-authoritative Phase 1 alpha state

## Architecture

The cognitive kernel remains a strict TypeScript modular monolith with a React/Vite desktop, shared runtime-validated contracts, and SQLite storage through Node's built-in `node:sqlite`. Phase 1 adds Rust only at the Linux IPC and native desktop boundaries. [ADR 0002](docs/adr/0002-typescript-modular-monolith.md) records the kernel choice; [ADR 0010](docs/adr/0010-bootable-phase-1-distribution.md), [ADR 0011](docs/adr/0011-phase-1-local-ipc.md), and [ADR 0012](docs/adr/0012-phase-1-state-is-non-authoritative.md) define the boot, transport, and trust boundaries.

The kernel owns authority: schemas, persistence, state transitions, scheduling, context access, capability policy, approvals, artifacts, manifests, and verification. The desktop is a constrained projection of kernel state. Model adapters can propose structured work but cannot mutate authoritative state directly.

Read [architecture](docs/architecture.md), [kernel contracts](docs/kernel-contracts.md), [semantic memory](docs/semantic-memory.md), [capability security](docs/capability-security.md), [model fabric](docs/model-fabric.md), [dynamic interfaces](docs/dynamic-interfaces.md), and the [threat model](docs/threat-model.md).

## Prerequisites

- Node.js 22.12 or newer (Node 24 is used in this workspace)
- npm 10 or newer
- Optional: `just` for the short command aliases
- To boot a published Phase 1 image: QEMU 9.2 or newer, `qemu-img`, matching OVMF firmware, and hardware virtualization when available
- To build the image: an x86-64 Debian 13 builder and the pinned toolchain listed in the [Phase 1 installation guide](distro/README.md)

No API key is needed for development or the demonstration.

## Phase 1: install and boot

There is no prebuilt disk image in this source checkout. When a qualified release publishes `aetheros-phase1-alpha.qcow2` and `SHA256SUMS`, download both, verify the checksum, and launch the immutable base through the supplied host launcher.

Windows PowerShell:

```powershell
.\distro\vm\Start-AetherOS.ps1 -Image C:\path\to\aetheros-phase1-alpha.qcow2
```

Linux:

```bash
bash ./distro/vm/launch.sh --image /path/to/aetheros-phase1-alpha.qcow2
```

Each launcher creates its own persistent QCOW2 overlay and paired UEFI-variable state; it never writes to the release base. The first boot opens GDM/GNOME Initial Setup so you can create the owner account, then the AetherOS GNOME session starts Aether Hub. No default password is embedded.

To build the disk from this repository, follow the complete [Phase 1 build and installation README](distro/README.md). Read the [Phase 1 release notes](distro/PHASE1-RELEASE-NOTES.md) before treating an artifact as releasable.

## Setup

```bash
npm install
```

Copy `.env.example` to `.env` only when changing defaults. Local state is written beneath `.aether/` unless `AETHER_DATA_DIR` is set.

## Development commands

```bash
npm run dev       # kernel on 127.0.0.1:4317, desktop on 127.0.0.1:4318
npm run demo      # start/seed the built-in approval-gated demonstration
npm run check     # formatting, lint, typecheck, tests, and production builds
```

With `just` installed, use `just dev`, `just demo`, and `just check`. The npm commands are authoritative fallbacks because `just` is not required.

## Demonstration

1. Run `npm run dev` and open `http://127.0.0.1:4318`.
2. Use the prefilled demonstration goal or enter:

   > Design a launch plan for a privacy-first personal knowledge application, produce the product brief and implementation outline, prepare a dynamic project workspace, and request approval before any external publication.

3. Create, compile, and run the goal. Watch the task graph and dynamically created agent processes enter ready/running states.
4. Inspect agent context and capability tabs. The timeline records a missing semantic context page and its resolution.
5. Open Approvals when the publication-planning agent pauses. Inspect the exact external-write action, then approve or reject it. The milestone never performs a real publication.
6. Inspect artifacts, the generated workspace, verification checks, and the full event timeline. The goal reaches `completed` only after required checks pass.

`npm run demo` provides the reproducible seeded form of the same API flow. It does not insert hardcoded final UI state.

## Model providers

The default `deterministic` provider is fully local. Remote execution fails closed unless credentials, privacy consent, pricing metadata, and a positive goal cost budget are all explicit. To select the optional OpenAI adapter:

```text
AETHER_MODEL_PROVIDER=openai
OPENAI_API_KEY=...
OPENAI_MODEL=gpt-5.4
OPENAI_ALLOW_RETENTION=true
OPENAI_INPUT_COST_PER_MILLION=...    # USD for the selected model
OPENAI_OUTPUT_COST_PER_MILLION=...   # USD for the selected model
AETHER_DEFAULT_MAX_COST_USD=...      # positive per-goal ceiling
```

`OPENAI_MODEL` is configurable; the value in `.env.example` is only a development default. `OPENAI_ALLOW_RETENTION` is explicit consent for provider-managed retention. Set `OPENAI_ALLOW_CONFIDENTIAL=true` only when remote use of policy-redacted confidential goal data is also intentional, and use current pricing for the exact model. Selecting and configuring a remote provider does **not** override a goal's approval policy: remote inference is treated as data egress and fails closed when that policy requires a generic approval the milestone cannot yet collect. Credentials are read from the environment and must not be committed. The adapter uses the Responses API; domain modules do not import the OpenAI SDK. It is SDK-type-checked and its policy/configuration boundaries are tested, but no live billable request was sent in this environment.

## Environment variables

- `AETHER_PRODUCT_NAME` / `VITE_PRODUCT_NAME`: runtime shell branding (default comes from the shared contracts package).
- `AETHER_HOST`, `AETHER_PORT`, `AETHER_DATA_DIR`: API bind address, port, and SQLite state directory.
- `AETHER_CORS_ORIGIN`: comma-separated allowed development origins.
- `AETHER_SCHEDULER_STEP_DELAY_MS`: visible/demo scheduler pacing; set `0` for tests.
- `AETHER_DESKTOP_DIST`: optional production desktop build path.
- `AETHER_ENV_FILE`: optional kernel environment-file path.
- `AETHER_MODEL_PROVIDER`: `deterministic` (default) or `openai`.
- `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_ALLOW_CONFIDENTIAL`, `OPENAI_ALLOW_RETENTION`, `OPENAI_INPUT_COST_PER_MILLION`, `OPENAI_OUTPUT_COST_PER_MILLION`, `AETHER_DEFAULT_MAX_COST_USD`: optional remote-provider controls described above.

## API summary

The kernel exposes typed JSON errors and validates request bodies, path parameters, and semantic addresses.

```text
POST /v1/goals                         GET /v1/goals
GET  /v1/goals/:goalId                 POST /v1/goals/:goalId/compile
POST /v1/goals/:goalId/run             POST /v1/goals/:goalId/cancel
GET  /v1/goals/:goalId/events          GET  /v1/goals/:goalId/agents
GET  /v1/goals/:goalId/tasks           GET  /v1/goals/:goalId/artifacts
GET  /v1/goals/:goalId/workspace       GET  /v1/memory/pages
GET  /v1/memory/pages/:address         POST /v1/memory/resolve
GET  /v1/capabilities                  GET  /v1/approvals
POST /v1/approvals/:id/approve         POST /v1/approvals/:id/reject
GET  /v1/models                        GET  /v1/system/health
GET  /v1/artifacts/:artifactId         POST /v1/demo
POST /v1/synthesis/dry-run
```

Full Context Page reads require `goalId`, `agentId`, and `purpose` query parameters and pass through the Context MMU; the unscoped list returns metadata and summaries only. The local API is unauthenticated and must remain on loopback or inside the development VM.

Cancellation requires a JSON `reason`. Event replay accepts `afterSequence` or the SSE `Last-Event-ID` header.

Synthesis dry-run requires `dryRun: true` plus an existing goal-scoped agent carrying a `synthesis.dry-run` grant. Both the goal and request approval policies must permit the local reversible dry-run; otherwise the route fails closed.

## Database

SQLite migrations create goals; tasks (dependency IDs live in each persisted task contract); agents; agent-context allocations; context pages; capability manifests and grants; approval requests; artifacts; workspace manifests; verification results; and the append-only event journal. Context reads are journal events, not a separate table. Structured columns support lifecycle queries; versioned contract payloads preserve the complete typed record. WAL mode and foreign keys are enabled.

## VM runtime

The supported Phase 1 target is QEMU x86-64. It boots a UEFI Debian 13 disk into GDM and the AetherOS GNOME session, starts `aetherd` and `aether-ipcd` as locked system identities, and launches Aether Hub as a desktop application. Standard GNOME remains usable if the Hub or Aether services fail. There is no SSH service, browser kiosk, host API port, or default account.

See the [VM launcher guide](distro/vm/README.md) for first boot, shutdown, reset and diagnostics, and [VM runtime verification](docs/vm-runtime.md) for the acceptance boundary. The implementation workstation had no Linux/mkosi/QEMU environment, so the source passed static and application checks here but the image-build and KVM/WHPX boot matrix remain release gates.

## Testing

`npm run check` regenerates contracts and checks tracked drift, then covers formatting, workspace lint/type checks, backend unit/transport/integration tests, desktop logic/component tests, and production builds. Critical kernel tests cover state-machine rejection, context access, approval enforcement, cancellation races, hostile provider output, persisted demo execution, and verifier-gated completion. Fastify tests and jsdom component tests are distinct from the manual in-app browser walkthrough recorded in the implementation report.

## Repository map

```text
apps/kernel-api       local cognitive kernel and HTTP/SSE API
apps/desktop          React/Vite AI-native desktop shell
packages/contracts    authoritative schemas, types, and schema generator
contracts/generated   generated JSON Schema (do not edit)
contracts/generated/examples  validated generated contract examples
fixtures              deterministic launch-plan inputs
scripts               cross-workspace dev/demo orchestration
docs                   architecture, security, roadmap, and ADRs
distro                Debian 13/mkosi image definition and release documentation
distro/vm             Linux KVM and Windows WHPX/TCG launchers
packages/ipcd         minimal Linux SOCK_SEQPACKET proxy
apps/kernel-api/test  kernel unit, transport, security, and integration tests
apps/desktop/src      desktop source plus colocated Vitest tests
```

## Known limitations

- The HTTP/SSE development runtime is single-user and unauthenticated; keep it on loopback. The packaged Phase 1 runtime has no HTTP listener but its local socket intentionally has no session identity and is safe only for the finite, secret-free, non-authoritative alpha registry.
- The local SQLite database and artifact/context payloads are plaintext at rest; rely on host/VM disk controls for this milestone.
- The OpenAI adapter is implemented but not live-tested without user credentials.
- Publication approval records consent but no external publisher is installed.
- The goal compiler and workspace composer use deterministic milestone templates; arbitrary goal decomposition and goal-adaptive layout are not implemented.
- `TaskGraph` rejects cycles, dangling/self/duplicate edges, and inconsistent dependency/parent projections. Agent parent hierarchy remains a cross-record concern, and SQLite does not yet enforce every same-goal/assigned-task composite relationship.
- Capability manifests carry schemas, but there is no generic schema-interpreting dispatcher; file/network/deployment providers are not implemented operating authority.
- Text retrieval is deterministic; embeddings and consolidation are extension interfaces, not current features.
- Event history is append-only through the kernel but is not yet cryptographically tamper-evident.
- State-transition/event pairs are transactional, but some entity-creation/event pairs still use consecutive autocommit operations.
- Goal and per-agent model/time/token/cost limits are enforced and each retry consumes request budget. Provider calls do not yet accept an abort signal, so cancellation fences subsequent writes but may not stop an in-flight or billable remote request; failures without usage metadata can also remain billable.
- Explicit approval mode fails closed before automatic compilation/execution because a generic pre-execution approval workflow is not implemented.
- Remote dry-run synthesis fails closed when a goal requires redaction; synthesis never sends a partially redacted plan that cannot be reconstructed safely.
- A process crash does not yet reconcile goals left in an in-flight `running` state on restart.
- Output-contract verification implements the milestone's required-key and bounded-text checks rather than the complete JSON Schema vocabulary.
- Artifact context provenance proves that referenced pages exist and were authorized, but it does not yet bind an immutable page version/hash and producing-task read record into each artifact.
- Synthesis produces a dry-run plan only; there is no generated-code execution or package installation.
- The Phase 1 image assets are statically reviewed but were not built or booted here because a Linux mkosi builder and QEMU are unavailable on this workstation.
- Multi-user isolation, signed packages, microVM sandboxes, independent model verification, and production capability providers remain roadmap work.
