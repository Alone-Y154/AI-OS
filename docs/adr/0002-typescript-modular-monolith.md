# ADR 0002: TypeScript modular monolith for the runnable milestone

**Status:** Accepted with planned review

The requested environment had Node 24 but no Rust compiler or Cargo. To deliver a tested end-to-end slice rather than unverified Rust source, the kernel is implemented as a strict TypeScript modular monolith. Contracts are runtime-validated and modules preserve the boundaries proposed for Rust crates. Revisit Rust extraction after profiling and once the toolchain is part of the supported environment; do not rewrite merely for language uniformity.
