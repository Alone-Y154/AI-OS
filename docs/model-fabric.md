# Model fabric

Domain modules depend on the `ModelProvider` interface rather than an SDK. A provider exposes identity, model capability/cost/privacy metadata, health, structured completion, streaming completion, and tool-capable completion surfaces.

## Deterministic provider

The default provider is local and deterministic. It produces a plan and artifacts from validated inputs, but its responses pass through the same compiler and scheduler interfaces as remote responses. Tests can therefore exercise persistence, permissions, page faults, approvals, and verification without credentials or network access.

## OpenAI adapter

The optional adapter uses the official OpenAI JavaScript SDK and the Responses API. Configuration is environment-only:

- `AETHER_MODEL_PROVIDER=openai`
- `OPENAI_API_KEY` (required only for this provider)
- `OPENAI_MODEL` (configurable; no domain module pins a model)
- `OPENAI_INPUT_COST_PER_MILLION` and `OPENAI_OUTPUT_COST_PER_MILLION` (required budget metadata, in USD)
- `AETHER_DEFAULT_MAX_COST_USD` (an explicit positive per-goal default when the remote provider is selected)
- `OPENAI_ALLOW_RETENTION=true` to explicitly acknowledge provider-managed retention
- `OPENAI_ALLOW_CONFIDENTIAL=true` only when the operator intentionally permits confidential, policy-redacted requests

The request uses `client.responses.create({ model, instructions, input })` and reads the response's text output. This shape was checked against the current official OpenAPI specification during implementation. Provider requests pass through provider-use checks and redaction, while journal events contain request metadata and usage rather than prompt content. Missing credentials, pricing, retention/privacy permission, positive cost budget, or goal-policy authority for remote data egress fail closed. Environment selection registers the adapter but never bypasses per-goal approval policy; the deterministic provider remains separately selectable.

## Future providers

Anthropic, Google, local, and custom providers implement the same interface and register health/capability metadata. Routing policy may later consider privacy, locality, latency, modality, quality, and budget; this milestone selects one configured provider per agent profile.
