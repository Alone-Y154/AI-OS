# Threat model

## Assets and trust

Protected assets are user context, provider credentials, local files, capability authority, approval decisions, artifacts, packages, and audit history. Untrusted inputs include user text, model output, imported context, browser requests, manifests, generated code, and external provider responses.

| Threat                          | Implemented control                                                                                               | Residual risk / next control                                                                           |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Prompt injection                | Model output has no direct authority; explicit grants, schemas, and policy evaluation                             | Content-level defenses and adversarial evals need expansion                                            |
| Malicious context pages         | Provenance, hashes, classification, access policy, bounded allocation, access journal                             | No content-signature or malware scanner yet                                                            |
| Untrusted generated code        | Dry-run synthesis only; no live install; manifest UI uses trusted registry                                        | Future sandbox and signed-package verifier required                                                    |
| Capability escalation           | Goal/agent-scoped active grants; unknown/missing grants denied; explicit policy checks on implemented invocations | No generic schema-interpreting dispatcher; single-user local process remains a broad OS trust boundary |
| Secret leakage                  | `.env` ignored; environment credentials; redaction boundary; metadata-only model events                           | Provider SDK/process memory can still contain a key                                                    |
| Cross-user memory leakage       | Local single-user default; goal/agent filtering                                                                   | Multi-user deployment is explicitly unsupported                                                        |
| Provider data exposure          | Local deterministic default; privacy metadata and adapter boundary                                                | Fine-grained provider retention policy enforcement is future work                                      |
| Approval spoofing               | Durable pending request IDs, normalized action context, state validation, audit events                            | Local API has no user authentication in this milestone                                                 |
| Event-log tampering             | Append-only application API and monotonic rows                                                                    | No cryptographic hash chain or external witness yet                                                    |
| Unsafe self-modification        | Synthesizer cannot install; no arbitrary UI code                                                                  | Package signing, atomic updater, and rollback are future work                                          |
| Compromised capability provider | Manifest availability/risk checks and audit events                                                                | Provider sandboxing and attestation are future work                                                    |
| Cancellation races              | Explicit terminal states and scheduler cancellation checkpoints                                                   | External providers may not honor cancellation instantly                                                |
| Public Phase 1 local socket     | Finite typed registry; deterministic provider only; dry-run execution; no-effect approval simulator               | No peer/session identity or multi-user privacy; do not store secrets                                   |
| Malicious VM host               | Explicitly outside the guest trust claim; release base hashing detects accidental changes                         | Host, QEMU, firmware, display, input, memory and backing storage can fully compromise the guest        |

## Deployment boundary

The development HTTP API binds to loopback by default. Exposing it requires authentication, CSRF protection, per-user data partitioning, encrypted storage, stronger event integrity, rate limits, and TLS.

The packaged Phase 1 image does not expose that HTTP API. Its public Unix socket is intentionally accessible to local desktop processes, carries no session identity, and is valid only because every registered operation is confined to non-authoritative alpha state or deterministic no-authority-effect simulation. The guest must contain no secrets. Any file, network, shell, package, deployment, remote-provider or real-approval method requires the later authority substrate and a different IPC trust policy.

For virtualization, the Windows/Linux host, QEMU, OVMF, virtual devices and backing storage are trusted. Phase 1 does not claim protection from a hostile hypervisor administrator and is not a hardened multi-user appliance.
