# AetherOS repository guidance

## Invariants

- Keep the default product name in `packages/contracts` and runtime overrides behind `AETHER_PRODUCT_NAME` / `VITE_PRODUCT_NAME`; do not bake branding into domain logic.
- Deterministic below, intelligent above: model output never grants authority, approves risk, or completes a goal.
- Goals and agents use persisted, validated state machines. Only verification may authorize goal completion.
- Agents receive explicit capability grants and bounded semantic context. Unknown or high-risk authority is denied or paused.
- Workspaces render trusted manifest components only. Never evaluate generated UI code.
- Keep the deterministic provider and full no-credential demo working.

## Boundaries

- `packages/contracts` is the authoritative hand-written contract source. Regenerate `contracts/generated`; never hand-edit it.
- Kernel provider SDKs stay inside model adapters. Domain, scheduler, policy, and verifier code must remain vendor-neutral.
- SQLite access stays behind persistence repositories/migrations. Event rows are append-only.
- `apps/desktop` consumes API contracts and a trusted component registry; it must not replicate kernel policy.
- Roadmap features are not current capabilities. Update `docs/roadmap.md` when status changes.

## Commands

```text
npm install
npm run dev
npm run demo
npm run check
```

`just dev`, `just demo`, and `just check` are equivalent when `just` is installed. Run the narrow workspace test while iterating, then `npm run check` before handoff.

## Security and definition of done

Do not commit credentials, widen filesystem/network scope implicitly, bypass approvals, execute generated code, or expose the loopback API without adding the controls listed in `docs/threat-model.md`. A change is done only when schemas, migrations, journal events, UI states, tests, docs, and generated contracts agree and the offline primary path passes.

Start with `docs/architecture.md`, `docs/kernel-contracts.md`, and `docs/threat-model.md`. Record material decisions in `docs/adr/`. The current milestone is **Goal → Agents → Semantic Memory → Dynamic Workspace → Verification**.
