# Software synthesis extension

The deterministic dry-run synthesizer accepts a typed `SynthesisRequest` and produces an implementation-plan artifact. It may describe work but cannot edit the live installation.

The contracts separate requested functionality, security boundaries, allowed filesystem/network scope, required tests, approval policy, workspace, result, independent verification, and installable package metadata.

The intended lifecycle is:

```text
Request → Specification → Isolated workspace → Codex implementation → Tests
→ Security checks → Preview → Signed package → Approval → Atomic installation
→ Rollback point
```

A future Codex CLI adapter must be explicitly enabled, operate only inside a newly allocated workspace, inherit no ambient credentials, and return an untrusted result. Verification and installation approval remain independent kernel steps.
