# ADR 0008: Explicit persisted state machines

**Status:** Accepted

Goal and agent state changes use allowlisted transitions. Invalid changes fail visibly and emit no partial state. Completion remains owned by verification rather than model output or UI requests.
