# Launch-plan demo fixture

`goal-request.json` is the natural-language input for the built-in vertical slice. It contains no generated outcome. The kernel compiles it, persists the task graph and hierarchical agents, resolves semantic memory through a real page fault, generates artifacts through the configured model provider, composes the trusted workspace, and pauses at the external-publication approval gate.

`expected-invariants.json` is an assertion aid for integration tests. Approving records an authorized local dry-run; rejecting records a policy-compliant denial. Neither decision contacts an external publication endpoint. Both then pass through the independent deterministic verification gate before the goal can complete.
