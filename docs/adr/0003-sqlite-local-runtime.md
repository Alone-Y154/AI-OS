# ADR 0003: SQLite for local persistence

**Status:** Accepted

SQLite provides transactions, migrations, structured filtering, full local operation, and a single portable state file. Access is centralized in `KernelStore`, which is an extraction seam rather than a fully replaceable persistence interface today. A distributed database would add operational risk without milestone value.
