# Dynamic interfaces

A workspace is data, not executable generated frontend code. The composer creates a versioned `WorkspaceManifest` for each goal. Component instances name a trusted registry type, data binding, layout area, actions, and optional visibility conditions.

The initial registry covers goal overview/command input, agent graph/status, task graph, memory inspector/context viewer, capability list, approval queue, artifact viewer, event timeline, verification panel, metrics/status cards, Markdown text, and key-value inspection.

The desktop validates manifests and renders only known component types. Unknown types become a safe unsupported-component state. Actions map to an explicit client action registry; strings from a manifest are never evaluated as JavaScript.

The current composer emits a deterministic milestone layout for every compiled goal and updates its bindings and version as state changes. Goal-adaptive component selection and layout are future work; “dynamic” currently means a persisted, typed, backend-composed manifest rendered by a trusted registry.

## Generated component extension

Future Codex-generated components require a separate package lifecycle: isolated source, tests, static/security checks, preview, signed package, explicit approval, atomic installation, and rollback point. They are not supported by the milestone runtime.
