import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { KernelError, notFound } from "../errors.js";
import { migrations } from "./migrations.js";

interface TimestampedEntity {
  id: string;
  createdAt: string;
  updatedAt: string;
}

interface StatefulEntity extends TimestampedEntity {
  status: string;
}

interface AgentEntity extends TimestampedEntity {
  parentGoalId: string;
  assignedTaskId: string;
  state: string;
  parentAgentId?: string | null;
}

interface TaskEntity extends TimestampedEntity {
  goalId: string;
  state: string;
}

interface AddressedPage {
  address: string;
  type: string;
  privacyClassification: string;
  summary: string;
  createdAt: string;
  updatedAt: string;
}

interface GrantEntity {
  id: string;
  goalId: string;
  agentId: string;
  capabilityId: string;
  grantedAt: string;
}

interface ApprovalEntity extends StatefulEntity {
  goalId: string;
  requestingAgentId: string;
}

interface ArtifactEntity {
  id: string;
  parentGoalId: string;
  producingAgentId?: string | null;
  kind: string;
  content: string;
  createdAt: string;
}

interface WorkspaceEntity extends TimestampedEntity {
  goalId: string;
  version: number;
}

interface VerificationEntity {
  id: string;
  goalId: string;
  status: string;
  startedAt: string;
}

interface EventEntity {
  id: string;
  goalId?: string | null;
  type: string;
  timestamp: string;
  sequence?: number;
}

interface ContextAllocation {
  agentId: string;
  address: string;
  loaded: boolean;
  allocatedAt: string;
  lastAccessedAt: string | null;
}

interface RowWithJson {
  json: string;
}

function parseRow<T>(row: unknown): T {
  return JSON.parse((row as RowWithJson).json) as T;
}

function stringify(value: unknown): string {
  return JSON.stringify(value);
}

function requirePath(path: string): string {
  if (path === ":memory:") return path;
  const absolutePath = resolve(path);
  mkdirSync(dirname(absolutePath), { recursive: true });
  return absolutePath;
}

export class KernelStore {
  readonly database: DatabaseSync;
  private transactionDepth = 0;
  private readonly afterCommitCallbacks: Array<() => void> = [];

  constructor(path = ":memory:") {
    this.database = new DatabaseSync(requirePath(path));
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    if (path !== ":memory:")
      this.database.exec(
        "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;",
      );
    this.migrate();
  }

  private migrate(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      ) STRICT;
    `);
    const applied = new Set(
      (
        this.database
          .prepare("SELECT version FROM schema_migrations")
          .all() as Array<{ version: number }>
      ).map(({ version }) => version),
    );

    for (const migration of migrations) {
      if (applied.has(migration.version)) continue;
      this.transaction(() => {
        this.database.exec(migration.sql);
        this.database
          .prepare(
            "INSERT INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?)",
          )
          .run(migration.version, migration.name, new Date().toISOString());
      });
    }
  }

  transaction<T>(operation: () => T): T {
    const depth = this.transactionDepth;
    const savepoint = `aether_nested_${depth}`;
    const callbackStart = this.afterCommitCallbacks.length;
    if (depth === 0) this.database.exec("BEGIN IMMEDIATE");
    else this.database.exec(`SAVEPOINT ${savepoint}`);
    this.transactionDepth += 1;
    let result: T;
    let committedCallbacks: Array<() => void> = [];
    try {
      result = operation();
      this.transactionDepth -= 1;
      if (depth === 0) {
        this.database.exec("COMMIT");
        committedCallbacks = this.afterCommitCallbacks.splice(0);
      } else {
        this.database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      }
    } catch (error) {
      this.transactionDepth -= 1;
      this.afterCommitCallbacks.splice(callbackStart);
      if (depth === 0) this.database.exec("ROLLBACK");
      else
        this.database.exec(
          `ROLLBACK TO SAVEPOINT ${savepoint}; RELEASE SAVEPOINT ${savepoint}`,
        );
      throw error;
    }
    // Delivery happens after the transaction scope. A disconnected SSE client
    // must never turn an already committed state change into a false rollback.
    for (const callback of committedCallbacks) {
      try {
        callback();
      } catch {
        // Durable journal replay is the recovery path for ephemeral listeners.
      }
    }
    return result;
  }

  afterCommit(callback: () => void): void {
    if (this.transactionDepth === 0) {
      try {
        callback();
      } catch {
        // The durable event is already committed. Replay heals ephemeral delivery.
      }
    } else this.afterCommitCallbacks.push(callback);
  }

  close(): void {
    this.database.close();
  }

  putGoal<T extends StatefulEntity>(goal: T): T {
    this.database
      .prepare(
        `
        INSERT INTO goals(id, status, json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET status = excluded.status, json = excluded.json, updated_at = excluded.updated_at
      `,
      )
      .run(
        goal.id,
        goal.status,
        stringify(goal),
        goal.createdAt,
        goal.updatedAt,
      );
    return goal;
  }

  getGoal<T extends StatefulEntity>(goalId: string): T {
    const row = this.database
      .prepare("SELECT json FROM goals WHERE id = ?")
      .get(goalId);
    if (!row) notFound("Goal", goalId);
    return parseRow<T>(row);
  }

  listGoals<T extends StatefulEntity>(): T[] {
    return this.database
      .prepare("SELECT json FROM goals ORDER BY created_at DESC, id DESC")
      .all()
      .map((row) => parseRow<T>(row));
  }

  putTask<T extends TaskEntity>(task: T, sortOrder = 0): T {
    this.database
      .prepare(
        `
        INSERT INTO tasks(id, goal_id, status, sort_order, json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET status = excluded.status, sort_order = excluded.sort_order,
          json = excluded.json, updated_at = excluded.updated_at
      `,
      )
      .run(
        task.id,
        task.goalId,
        task.state,
        sortOrder,
        stringify(task),
        task.createdAt,
        task.updatedAt,
      );
    return task;
  }

  getTask<T extends TaskEntity>(taskId: string): T {
    const row = this.database
      .prepare("SELECT json FROM tasks WHERE id = ?")
      .get(taskId);
    if (!row) notFound("Task", taskId);
    return parseRow<T>(row);
  }

  listTasks<T extends TaskEntity>(goalId: string): T[] {
    return this.database
      .prepare(
        "SELECT json FROM tasks WHERE goal_id = ? ORDER BY sort_order, created_at",
      )
      .all(goalId)
      .map((row) => parseRow<T>(row));
  }

  putAgent<T extends AgentEntity>(agent: T): T {
    this.database
      .prepare(
        `
        INSERT INTO agents(id, goal_id, parent_agent_id, task_id, state, json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET state = excluded.state, json = excluded.json, updated_at = excluded.updated_at
      `,
      )
      .run(
        agent.id,
        agent.parentGoalId,
        agent.parentAgentId ?? null,
        agent.assignedTaskId,
        agent.state,
        stringify(agent),
        agent.createdAt,
        agent.updatedAt,
      );
    return agent;
  }

  getAgent<T extends AgentEntity>(agentId: string): T {
    const row = this.database
      .prepare("SELECT json FROM agents WHERE id = ?")
      .get(agentId);
    if (!row) notFound("Agent", agentId);
    return parseRow<T>(row);
  }

  listAgents<T extends AgentEntity>(goalId: string): T[] {
    return this.database
      .prepare("SELECT json FROM agents WHERE goal_id = ? ORDER BY created_at")
      .all(goalId)
      .map((row) => parseRow<T>(row));
  }

  putContextPage<T extends AddressedPage>(page: T, content: string): T {
    const searchText =
      `${page.address} ${page.summary} ${content}`.toLocaleLowerCase();
    this.database
      .prepare(
        `
        INSERT INTO context_pages(address, memory_type, privacy_classification, search_text, content, json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(address) DO UPDATE SET memory_type = excluded.memory_type,
          privacy_classification = excluded.privacy_classification, search_text = excluded.search_text,
          content = excluded.content, json = excluded.json, updated_at = excluded.updated_at
      `,
      )
      .run(
        page.address,
        page.type,
        page.privacyClassification,
        searchText,
        content,
        stringify(page),
        page.createdAt,
        page.updatedAt,
      );
    return page;
  }

  getContextPage<T extends AddressedPage>(address: string): T | undefined {
    const row = this.database
      .prepare("SELECT json FROM context_pages WHERE address = ?")
      .get(address);
    return row ? parseRow<T>(row) : undefined;
  }

  getContextContent(address: string): string | undefined {
    const row = this.database
      .prepare("SELECT content FROM context_pages WHERE address = ?")
      .get(address) as { content: string } | undefined;
    return row?.content;
  }

  listContextPages<T extends AddressedPage>(
    filters: {
      type?: string;
      privacyClassification?: string;
      query?: string;
      limit?: number;
      offset?: number;
    } = {},
  ): T[] {
    const conditions: string[] = [];
    const parameters: SQLInputValue[] = [];
    if (filters.type) {
      conditions.push("memory_type = ?");
      parameters.push(filters.type);
    }
    if (filters.privacyClassification) {
      conditions.push("privacy_classification = ?");
      parameters.push(filters.privacyClassification);
    }
    if (filters.query) {
      conditions.push("search_text LIKE ? ESCAPE '\\'");
      const escaped = filters.query
        .toLocaleLowerCase()
        .replaceAll("\\", "\\\\")
        .replaceAll("%", "\\%")
        .replaceAll("_", "\\_");
      parameters.push(`%${escaped}%`);
    }
    const where =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    parameters.push(Math.min(Math.max(filters.limit ?? 100, 1), 500));
    parameters.push(Math.max(filters.offset ?? 0, 0));
    return this.database
      .prepare(
        `SELECT json FROM context_pages ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
      )
      .all(...parameters)
      .map((row) => parseRow<T>(row));
  }

  allocateContext(
    agentId: string,
    address: string,
    loaded: boolean,
    timestamp: string,
  ): ContextAllocation {
    this.database
      .prepare(
        `
        INSERT INTO context_allocations(agent_id, address, loaded, allocated_at, last_accessed_at)
        VALUES (?, ?, ?, ?, NULL)
        ON CONFLICT(agent_id, address) DO UPDATE SET loaded = max(loaded, excluded.loaded)
      `,
      )
      .run(agentId, address, loaded ? 1 : 0, timestamp);
    return this.getContextAllocation(agentId, address) as ContextAllocation;
  }

  markContextLoaded(
    agentId: string,
    address: string,
    timestamp: string,
  ): ContextAllocation {
    const result = this.database
      .prepare(
        "UPDATE context_allocations SET loaded = 1, last_accessed_at = ? WHERE agent_id = ? AND address = ?",
      )
      .run(timestamp, agentId, address);
    if (result.changes === 0)
      return this.allocateContext(agentId, address, true, timestamp);
    return this.getContextAllocation(agentId, address) as ContextAllocation;
  }

  getContextAllocation(
    agentId: string,
    address: string,
  ): ContextAllocation | undefined {
    const row = this.database
      .prepare(
        `
        SELECT agent_id AS agentId, address, loaded, allocated_at AS allocatedAt,
          last_accessed_at AS lastAccessedAt
        FROM context_allocations WHERE agent_id = ? AND address = ?
      `,
      )
      .get(agentId, address) as
      | {
          agentId: string;
          address: string;
          loaded: number;
          allocatedAt: string;
          lastAccessedAt: string | null;
        }
      | undefined;
    return row ? { ...row, loaded: row.loaded === 1 } : undefined;
  }

  listContextAllocations(agentId: string): ContextAllocation[] {
    const rows = this.database
      .prepare(
        `
        SELECT agent_id AS agentId, address, loaded, allocated_at AS allocatedAt,
          last_accessed_at AS lastAccessedAt
        FROM context_allocations WHERE agent_id = ? ORDER BY allocated_at, address
      `,
      )
      .all(agentId) as unknown as Array<{
      agentId: string;
      address: string;
      loaded: number;
      allocatedAt: string;
      lastAccessedAt: string | null;
    }>;
    return rows.map((row) => ({ ...row, loaded: row.loaded === 1 }));
  }

  putCapability<T extends { id: string; riskClass: string }>(capability: T): T {
    this.database
      .prepare(
        `
        INSERT INTO capability_manifests(id, risk_class, json) VALUES (?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET risk_class = excluded.risk_class, json = excluded.json
      `,
      )
      .run(capability.id, capability.riskClass, stringify(capability));
    return capability;
  }

  getCapability<T extends { id: string; riskClass: string }>(
    capabilityId: string,
  ): T {
    const row = this.database
      .prepare("SELECT json FROM capability_manifests WHERE id = ?")
      .get(capabilityId);
    if (!row) notFound("Capability", capabilityId);
    return parseRow<T>(row);
  }

  listCapabilities<T extends { id: string; riskClass: string }>(): T[] {
    return this.database
      .prepare("SELECT json FROM capability_manifests ORDER BY id")
      .all()
      .map((row) => parseRow<T>(row));
  }

  putGrant<T extends GrantEntity>(grant: T): T {
    this.database
      .prepare(
        `
        INSERT INTO capability_grants(id, goal_id, agent_id, capability_id, json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET json = excluded.json
      `,
      )
      .run(
        grant.id,
        grant.goalId,
        grant.agentId,
        grant.capabilityId,
        stringify(grant),
        grant.grantedAt,
      );
    return grant;
  }

  listGrants<T extends GrantEntity>(agentId: string): T[] {
    return this.database
      .prepare(
        "SELECT json FROM capability_grants WHERE agent_id = ? ORDER BY created_at",
      )
      .all(agentId)
      .map((row) => parseRow<T>(row));
  }

  listGoalGrants<T extends GrantEntity>(goalId: string): T[] {
    return this.database
      .prepare(
        "SELECT json FROM capability_grants WHERE goal_id = ? ORDER BY created_at",
      )
      .all(goalId)
      .map((row) => parseRow<T>(row));
  }

  putApproval<T extends ApprovalEntity>(approval: T): T {
    this.database
      .prepare(
        `
        INSERT INTO approvals(id, goal_id, agent_id, status, json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET status = excluded.status, json = excluded.json, updated_at = excluded.updated_at
      `,
      )
      .run(
        approval.id,
        approval.goalId,
        approval.requestingAgentId,
        approval.status,
        stringify(approval),
        approval.createdAt,
        approval.updatedAt,
      );
    return approval;
  }

  getApproval<T extends ApprovalEntity>(approvalId: string): T {
    const row = this.database
      .prepare("SELECT json FROM approvals WHERE id = ?")
      .get(approvalId);
    if (!row) notFound("Approval", approvalId);
    return parseRow<T>(row);
  }

  listApprovals<T extends ApprovalEntity>(
    filters: { goalId?: string; status?: string } = {},
  ): T[] {
    const clauses: string[] = [];
    const parameters: SQLInputValue[] = [];
    if (filters.goalId) {
      clauses.push("goal_id = ?");
      parameters.push(filters.goalId);
    }
    if (filters.status) {
      clauses.push("status = ?");
      parameters.push(filters.status);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    return this.database
      .prepare(`SELECT json FROM approvals ${where} ORDER BY created_at DESC`)
      .all(...parameters)
      .map((row) => parseRow<T>(row));
  }

  putArtifact<T extends ArtifactEntity>(artifact: T): T {
    this.database
      .prepare(
        `
        INSERT INTO artifacts(id, goal_id, agent_id, kind, content, json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET content = excluded.content, json = excluded.json
      `,
      )
      .run(
        artifact.id,
        artifact.parentGoalId,
        artifact.producingAgentId ?? null,
        artifact.kind,
        artifact.content,
        stringify(artifact),
        artifact.createdAt,
      );
    return artifact;
  }

  getArtifact<T extends ArtifactEntity>(artifactId: string): T {
    const row = this.database
      .prepare("SELECT json FROM artifacts WHERE id = ?")
      .get(artifactId);
    if (!row) notFound("Artifact", artifactId);
    return parseRow<T>(row);
  }

  listArtifacts<T extends ArtifactEntity>(goalId: string): T[] {
    return this.database
      .prepare(
        "SELECT json FROM artifacts WHERE goal_id = ? ORDER BY created_at",
      )
      .all(goalId)
      .map((row) => parseRow<T>(row));
  }

  putWorkspace<T extends WorkspaceEntity>(workspace: T): T {
    this.database
      .prepare(
        `
        INSERT INTO workspaces(id, goal_id, version, json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET version = excluded.version, json = excluded.json, updated_at = excluded.updated_at
      `,
      )
      .run(
        workspace.id,
        workspace.goalId,
        workspace.version,
        stringify(workspace),
        workspace.createdAt,
        workspace.updatedAt,
      );
    return workspace;
  }

  getWorkspaceByGoal<T extends WorkspaceEntity>(goalId: string): T | undefined {
    const row = this.database
      .prepare("SELECT json FROM workspaces WHERE goal_id = ?")
      .get(goalId);
    return row ? parseRow<T>(row) : undefined;
  }

  putVerification<T extends VerificationEntity>(verification: T): T {
    this.database
      .prepare(
        `
        INSERT INTO verifications(id, goal_id, status, json, created_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET status = excluded.status, json = excluded.json
      `,
      )
      .run(
        verification.id,
        verification.goalId,
        verification.status,
        stringify(verification),
        verification.startedAt,
      );
    return verification;
  }

  listVerifications<T extends VerificationEntity>(goalId: string): T[] {
    return this.database
      .prepare(
        "SELECT json FROM verifications WHERE goal_id = ? ORDER BY created_at",
      )
      .all(goalId)
      .map((row) => parseRow<T>(row));
  }

  latestVerification<T extends VerificationEntity>(
    goalId: string,
  ): T | undefined {
    const row = this.database
      .prepare(
        "SELECT json FROM verifications WHERE goal_id = ? ORDER BY created_at DESC LIMIT 1",
      )
      .get(goalId);
    return row ? parseRow<T>(row) : undefined;
  }

  appendEvent<T extends EventEntity>(event: T): T & { sequence: number } {
    const result = this.database
      .prepare(
        "INSERT INTO events(id, goal_id, type, created_at, json) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        event.id,
        event.goalId ?? null,
        event.type,
        event.timestamp,
        stringify(event),
      );
    return { ...event, sequence: Number(result.lastInsertRowid) };
  }

  listEvents<T extends EventEntity>(
    goalId: string,
    afterSequence = 0,
    limit = 1_000,
  ): Array<T & { sequence: number }> {
    const rows = this.database
      .prepare(
        `
        SELECT sequence, json FROM events
        WHERE goal_id = ? AND sequence > ? ORDER BY sequence LIMIT ?
      `,
      )
      .all(
        goalId,
        afterSequence,
        Math.min(Math.max(limit, 1), 10_000),
      ) as unknown as Array<{
      sequence: number;
      json: string;
    }>;
    return rows.map(({ sequence, json }) => ({
      ...(JSON.parse(json) as T),
      sequence,
    }));
  }

  maxEventSequence(goalId: string): number {
    const row = this.database
      .prepare(
        "SELECT coalesce(max(sequence), 0) AS sequence FROM events WHERE goal_id = ?",
      )
      .get(goalId) as { sequence: number };
    return row.sequence;
  }

  assertHealthy(): void {
    const result = this.database.prepare("PRAGMA quick_check").get() as Record<
      string,
      string
    >;
    if (!Object.values(result).includes("ok")) {
      throw new KernelError(
        "INTERNAL_ERROR",
        "SQLite integrity check failed",
        500,
        result,
      );
    }
  }
}
