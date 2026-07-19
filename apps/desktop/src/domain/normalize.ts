import { WorkspaceManifestSchema } from "@aether-os/contracts";
import type {
  ArtifactView,
  GoalView,
  JournalEventView,
  TaskView,
  TrustedComponentSpec,
  WorkspaceView,
} from "./types";

export function unwrapData<T>(body: unknown): T {
  if (body && typeof body === "object" && "data" in body) {
    return (body as { data: T }).data;
  }
  return body as T;
}

export function asArray<T>(body: unknown): T[] {
  const value = unwrapData<unknown>(body);
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === "object") {
    for (const key of [
      "items",
      "results",
      "events",
      "goals",
      "agents",
      "tasks",
      "artifacts",
    ]) {
      const candidate = (value as Record<string, unknown>)[key];
      if (Array.isArray(candidate)) return candidate as T[];
    }
  }
  return [];
}

export function normalizeGoal(input: unknown): GoalView {
  const raw = asRecord(input);
  return {
    ...raw,
    id: String(raw.id ?? ""),
    userIntent: String(raw.userIntent ?? raw.user_intent ?? raw.intent ?? ""),
    desiredOutcomes: toDescriptionArray(
      raw.desiredOutcomes ?? raw.desired_outcomes,
    ),
    constraints: toDescriptionArray(raw.constraints),
    completionCriteria: toDescriptionArray(
      raw.completionCriteria ?? raw.completion_criteria,
    ),
    status: String(raw.status ?? "draft"),
    createdAt: String(raw.createdAt ?? raw.created_at ?? ""),
    updatedAt: String(raw.updatedAt ?? raw.updated_at ?? ""),
  };
}

export function normalizeTask(input: unknown): TaskView {
  const raw = asRecord(input);
  return {
    ...raw,
    id: String(raw.id ?? ""),
    title: String(raw.title ?? raw.name ?? raw.objective ?? "Untitled task"),
    description: optionalString(raw.description),
    state: String(raw.state ?? raw.status ?? "pending"),
    dependencyIds: toIdArray(
      raw.dependencyIds ?? raw.dependsOn ?? raw.depends_on ?? raw.dependencies,
    ),
    assignedAgentId: (raw.assignedAgentId ?? raw.assigned_agent_id ?? null) as
      string | null,
    goalId: String(raw.goalId ?? raw.goal_id ?? ""),
  };
}

export function normalizeArtifact(input: unknown): ArtifactView {
  const wrapper = asRecord(input);
  const raw =
    wrapper.artifact && typeof wrapper.artifact === "object"
      ? asRecord(wrapper.artifact)
      : wrapper;
  const contentResource =
    wrapper.content && typeof wrapper.content === "object"
      ? asRecord(wrapper.content)
      : {};
  const rawContent = contentResource.content;
  return {
    ...raw,
    id: String(raw.id ?? ""),
    name: String(raw.name ?? raw.title ?? raw.filename ?? "Artifact"),
    goalId: optionalString(raw.goalId ?? raw.parentGoalId ?? raw.goal_id),
    agentId: optionalString(
      raw.agentId ?? raw.producingAgentId ?? raw.agent_id,
    ),
    artifactType: String(
      raw.artifactType ??
        raw.artifact_type ??
        raw.kind ??
        raw.type ??
        "document",
    ),
    mimeType: String(
      raw.mimeType ??
        raw.mime_type ??
        raw.contentType ??
        contentResource.contentType ??
        "",
    ),
    uri: optionalString(
      raw.uri ??
        (typeof raw.storageRef === "object"
          ? asRecord(raw.storageRef).uri
          : undefined),
    ),
    summary: optionalString(raw.summary ?? raw.description),
    content:
      typeof rawContent === "string"
        ? rawContent
        : rawContent === undefined
          ? optionalString(raw.content)
          : JSON.stringify(rawContent, null, 2),
    verified: raw.verified === true || raw.verificationStatus === "passed",
    createdAt: String(raw.createdAt ?? raw.created_at ?? ""),
  };
}

export function normalizeEvent(
  input: unknown,
  eventType?: string,
): JournalEventView | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const payload =
    raw.payload && typeof raw.payload === "object" ? raw.payload : raw;
  return {
    id: String(raw.id ?? crypto.randomUUID()),
    sequence: typeof raw.sequence === "number" ? raw.sequence : undefined,
    type: String(raw.type ?? eventType ?? "system.event"),
    goalId: optionalString(raw.goalId ?? raw.goal_id),
    agentId: optionalString(raw.agentId ?? raw.agent_id),
    taskId: optionalString(raw.taskId ?? raw.task_id),
    timestamp: String(
      raw.timestamp ??
        raw.createdAt ??
        raw.created_at ??
        new Date().toISOString(),
    ),
    payload: payload as Record<string, unknown>,
  };
}

export const trustedComponentTypes = new Set([
  "goal-overview",
  "task-graph",
  "agent-processes",
  "context-allocation",
  "approval-queue",
  "artifact-viewer",
  "verification-status",
  "event-timeline",
  "memory-index",
  "capability-index",
  "system-status",
]);

const componentAliases: Record<string, string> = {
  "goal.overview": "goal-overview",
  "goal.command_input": "goal-overview",
  "agent.graph": "agent-processes",
  "agent.status_list": "agent-processes",
  "task.graph": "task-graph",
  "memory.inspector": "context-allocation",
  "memory.context_page": "memory-index",
  "capability.list": "capability-index",
  "approval.queue": "approval-queue",
  "artifact.viewer": "artifact-viewer",
  "event.timeline": "event-timeline",
  "verification.panel": "verification-status",
  "metric.status_cards": "system-status",
  "document.markdown": "artifact-viewer",
  "inspector.key_value": "system-status",
  goal_summary: "goal-overview",
  goal_progress: "goal-overview",
  task_graph: "task-graph",
  agent_grid: "agent-processes",
  agent_processes: "agent-processes",
  context_ledger: "context-allocation",
  context_allocation: "context-allocation",
  approvals: "approval-queue",
  approval_queue: "approval-queue",
  artifacts: "artifact-viewer",
  artifact_gallery: "artifact-viewer",
  verification: "verification-status",
  event_timeline: "event-timeline",
  memory: "memory-index",
  capabilities: "capability-index",
  system: "system-status",
};

export function normalizeComponentType(value: unknown): string {
  const raw = String(value ?? "")
    .trim()
    .toLowerCase();
  return componentAliases[raw] ?? raw.replaceAll("_", "-");
}

export class WorkspaceManifestValidationError extends Error {
  constructor(readonly issues: unknown) {
    super(
      "The kernel returned an invalid workspace manifest. Rendering was blocked.",
    );
    this.name = "WorkspaceManifestValidationError";
  }
}

export function normalizeWorkspaceManifest(
  input: unknown,
): WorkspaceView | null {
  const value = unwrapData<unknown>(input);
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const manifestCandidate = raw.workspace ?? raw.manifest ?? raw;
  if (!manifestCandidate || typeof manifestCandidate !== "object") return null;
  const validated = WorkspaceManifestSchema.safeParse(manifestCandidate);
  if (!validated.success)
    throw new WorkspaceManifestValidationError(validated.error.issues);
  const manifest = validated.data;
  const columns = manifest.layout.columns;
  const source = manifest.components;
  const components: TrustedComponentSpec[] = source.map((item, index) => {
    return {
      id: String(item.id ?? `component-${index + 1}`),
      type: normalizeComponentType(item.type),
      title: item.title ?? undefined,
      span: spanFromPlacement(item.placement.width, columns),
      placement: item.placement,
      props: item.props,
      dataBindings: item.dataBindings,
      actionIds: item.actionIds,
      visibilityRules: item.visibilityRules,
    };
  });
  return {
    id: manifest.id,
    goalId: manifest.goalId,
    version: manifest.version,
    title: manifest.title,
    updatedAt: manifest.updatedAt,
    layout: manifest.layout,
    actions: manifest.actions,
    components,
  };
}

function spanFromPlacement(
  width: number,
  columns: number,
): TrustedComponentSpec["span"] {
  const ratio = width / columns;
  if (ratio >= 0.9) return "full";
  if (ratio >= 0.6) return "wide";
  if (ratio >= 0.4) return "half";
  return "third";
}

function toDescriptionArray(value: unknown): GoalView["desiredOutcomes"] {
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (item && typeof item === "object") {
        const record = asRecord(item);
        return {
          ...record,
          description: String(
            record.description ??
              record.summary ??
              record.title ??
              record.id ??
              "",
          ),
        };
      }
      return String(item);
    });
  }
  if (typeof value === "string" && value) return [value];
  return [];
}

function toIdArray(value: unknown): string[] {
  if (!Array.isArray(value))
    return typeof value === "string" && value ? [value] : [];
  return value
    .map((item) => {
      if (item && typeof item === "object") {
        const record = asRecord(item);
        return String(
          record.id ??
            record.taskId ??
            record.task_id ??
            record.fromTaskId ??
            "",
        );
      }
      return String(item);
    })
    .filter(Boolean);
}

function optionalString(value: unknown): string | undefined {
  return value === undefined || value === null || value === ""
    ? undefined
    : String(value);
}

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === "object"
    ? (value as Record<string, any>)
    : {};
}
