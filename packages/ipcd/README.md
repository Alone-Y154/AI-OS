# aether-ipcd (Phase 1)

`aether-ipcd` is the Linux-only, non-authoritative Phase 1 transport adapter.
It accepts one strict JSON request per `AF_UNIX/SOCK_SEQPACKET` packet and
forwards it to the private TypeScript `aetherd` socket using a four-byte,
big-endian length prefix. It contains no policy, goal state, file-descriptor
custody, approval authority, network listener, or HTTP fallback.

Build on Linux with `cargo build --release --locked`. The output is
`target/release/aether-ipcd`.

```text
aether-ipcd \
  --listen /run/aetheros/aether-ipcd.sock \
  --backend /run/aetheros/aetherd.sock \
  --socket-mode 0666
```

Mode `0666` is permitted only in the secret-free, single-user Phase 1 image.
The helper defaults to `0660`; an authoritative or multi-user release must use
authenticated session identities rather than the Phase 1 public mode.
Phase 1 makes no peer-identity or per-user privacy claim: the proxy does not
turn the connecting Unix UID into an authenticated Aether identity.
