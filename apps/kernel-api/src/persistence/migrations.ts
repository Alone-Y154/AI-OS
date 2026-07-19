export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const migrations: readonly Migration[] = [
  {
    version: 1,
    name: "initial_kernel_schema",
    sql: `
      CREATE TABLE goals (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX tasks_goal_id_idx ON tasks(goal_id, sort_order);

      CREATE TABLE agents (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        parent_agent_id TEXT,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        state TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX agents_goal_id_idx ON agents(goal_id, created_at);

      CREATE TABLE context_pages (
        address TEXT PRIMARY KEY,
        memory_type TEXT NOT NULL,
        privacy_classification TEXT NOT NULL,
        search_text TEXT NOT NULL,
        content TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX context_pages_memory_type_idx ON context_pages(memory_type);

      CREATE TABLE context_allocations (
        agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        address TEXT NOT NULL REFERENCES context_pages(address) ON DELETE CASCADE,
        loaded INTEGER NOT NULL CHECK (loaded IN (0, 1)),
        allocated_at TEXT NOT NULL,
        last_accessed_at TEXT,
        PRIMARY KEY (agent_id, address)
      ) STRICT;

      CREATE TABLE capability_manifests (
        id TEXT PRIMARY KEY,
        risk_class TEXT NOT NULL,
        json TEXT NOT NULL
      ) STRICT;

      CREATE TABLE capability_grants (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        capability_id TEXT NOT NULL REFERENCES capability_manifests(id),
        json TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX capability_grants_agent_id_idx ON capability_grants(agent_id);

      CREATE TABLE approvals (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX approvals_status_idx ON approvals(status, created_at);
      CREATE UNIQUE INDEX approvals_pending_agent_capability_idx
        ON approvals(agent_id, json_extract(json, '$.capabilityId'))
        WHERE status = 'pending';

      CREATE TABLE artifacts (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
        kind TEXT NOT NULL,
        content TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX artifacts_goal_id_idx ON artifacts(goal_id, created_at);

      CREATE TABLE workspaces (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL UNIQUE REFERENCES goals(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE verifications (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        json TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX verifications_goal_id_idx ON verifications(goal_id, created_at);

      CREATE TABLE events (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        goal_id TEXT,
        type TEXT NOT NULL,
        created_at TEXT NOT NULL,
        json TEXT NOT NULL
      ) STRICT;
      CREATE INDEX events_goal_sequence_idx ON events(goal_id, sequence);

      CREATE TRIGGER events_append_only_update
      BEFORE UPDATE ON events BEGIN
        SELECT RAISE(ABORT, 'event journal is append-only');
      END;
      CREATE TRIGGER events_append_only_delete
      BEFORE DELETE ON events BEGIN
        SELECT RAISE(ABORT, 'event journal is append-only');
      END;
    `,
  },
] as const;
