# Semantic virtual memory

The Context MMU treats context as a permissioned semantic address space, not one giant prompt or one vector index.

## Address families

`ctx://identity`, `ctx://preferences`, `ctx://goals`, `ctx://projects`, `ctx://artifacts`, `ctx://skills`, `ctx://system`, and `ctx://sessions` divide durable concerns. Context kinds cover working, episodic, semantic, procedural, artifact, identity, preference, system, and session memory. The append-only journal is the historical source for inspecting execution history.

## Allocation

An agent begins with compact summaries and semantic addresses selected by its task, privacy classification, and access policy. Full content is referenced rather than copied. Allocations are agent-specific and journaled.

## Page faults

When an agent needs unavailable context it issues an address or semantic query. The MMU:

1. normalizes and validates the request;
2. filters by goal, privacy, and agent access policy;
3. applies structured filters and deterministic case-insensitive substring search to bounded candidates;
4. returns only policy-authorized pages within the allocation's page/token limits;
5. updates last-access metadata; and
6. records `context.page_faulted`, `context.page_fault_resolved`, and `context.read` events.

No external embedding service is required. The search interface can later add local or remote semantic ranking without changing access-control, provenance, version, or stored-relationship contracts. Relationship-aware filtering is not implemented yet.

## Provenance and integrity

Pages store a content hash, source provenance, confidence, version, and relationships. These fields allow the verifier to detect missing provenance and give future consolidation jobs enough information to supersede rather than overwrite memory.

## Privacy

Classification is enforced before content is passed to a model provider. Provider adapters receive an explicit redaction boundary. The kernel journals request metadata and usage around adapter calls while omitting prompt and page content. Multi-user isolation is not implemented in this milestone and is a prerequisite for shared-host deployment.
