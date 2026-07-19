import type {
  AgentView,
  ApprovalView,
  ArtifactView,
  CapabilityView,
  ContextPageView,
  GoalView,
  JournalEventView,
  ModelView,
  SystemHealthView,
  TaskView,
  WorkspaceView,
  RawVerificationResult,
} from "../domain/types";
import type { StreamStatus } from "../api/client";

export const navigationIds = [
  "goals",
  "workspaces",
  "agents",
  "memory",
  "capabilities",
  "approvals",
  "artifacts",
  "system",
] as const;

export type NavigationId = (typeof navigationIds)[number];
export type BusyAction =
  "boot" | "create" | "compile" | "run" | "cancel" | "approval" | null;

export interface DesktopState {
  goals: GoalView[];
  selectedGoalId: string | null;
  view: NavigationId;
  tasks: TaskView[];
  agents: AgentView[];
  artifacts: ArtifactView[];
  approvals: ApprovalView[];
  memoryPages: ContextPageView[];
  capabilities: CapabilityView[];
  models: ModelView[];
  workspace: WorkspaceView | null;
  events: JournalEventView[];
  health: SystemHealthView | null;
  verification: RawVerificationResult | null;
  streamStatus: StreamStatus;
  busy: BusyAction;
  error: string | null;
  inspectorOpen: boolean;
  commandOpen: boolean;
}

export const initialDesktopState: DesktopState = {
  goals: [],
  selectedGoalId: null,
  view: "goals",
  tasks: [],
  agents: [],
  artifacts: [],
  approvals: [],
  memoryPages: [],
  capabilities: [],
  models: [],
  workspace: null,
  events: [],
  health: null,
  verification: null,
  streamStatus: "offline",
  busy: "boot",
  error: null,
  inspectorOpen: true,
  commandOpen: false,
};

export type DesktopAction =
  | {
      type: "booted";
      payload: Pick<
        DesktopState,
        | "goals"
        | "approvals"
        | "memoryPages"
        | "capabilities"
        | "models"
        | "health"
      >;
    }
  | { type: "select-goal"; goalId: string }
  | {
      type: "goal-loaded";
      goal: GoalView;
      tasks: TaskView[];
      agents: AgentView[];
      artifacts: ArtifactView[];
      workspace: WorkspaceView | null;
      events: JournalEventView[];
      verification: RawVerificationResult | null;
    }
  | { type: "goal-upserted"; goal: GoalView }
  | {
      type: "resources-refreshed";
      tasks: TaskView[];
      agents: AgentView[];
      artifacts: ArtifactView[];
      approvals: ApprovalView[];
      workspace: WorkspaceView | null;
      memoryPages?: ContextPageView[];
      events?: JournalEventView[];
      verification?: RawVerificationResult | null;
    }
  | { type: "event-received"; event: JournalEventView }
  | { type: "approval-resolved"; approval: ApprovalView }
  | { type: "memory-refreshed"; pages: ContextPageView[] }
  | { type: "view-selected"; view: NavigationId }
  | { type: "stream-status"; status: StreamStatus }
  | { type: "busy"; busy: BusyAction }
  | { type: "error"; message: string | null }
  | { type: "toggle-inspector" }
  | { type: "command-open"; open: boolean };

export function desktopReducer(
  state: DesktopState,
  action: DesktopAction,
): DesktopState {
  switch (action.type) {
    case "booted":
      return {
        ...state,
        ...action.payload,
        selectedGoalId:
          state.selectedGoalId ?? action.payload.goals[0]?.id ?? null,
        busy: null,
      };
    case "select-goal":
      return {
        ...state,
        selectedGoalId: action.goalId,
        tasks: [],
        agents: [],
        artifacts: [],
        workspace: null,
        events: [],
        verification: null,
        error: null,
      };
    case "goal-loaded":
      return {
        ...state,
        goals: upsertById(state.goals, action.goal),
        selectedGoalId: action.goal.id,
        tasks: action.tasks,
        agents: action.agents,
        artifacts: action.artifacts,
        workspace: action.workspace,
        events: sortEvents(action.events),
        verification: action.verification,
      };
    case "goal-upserted":
      return {
        ...state,
        goals: upsertById(state.goals, action.goal),
        selectedGoalId: action.goal.id,
      };
    case "resources-refreshed":
      return {
        ...state,
        tasks: action.tasks,
        agents: action.agents,
        artifacts: action.artifacts,
        approvals: action.approvals,
        workspace: action.workspace,
        memoryPages: action.memoryPages ?? state.memoryPages,
        events: action.events ? sortEvents(action.events) : state.events,
        verification:
          action.verification === undefined
            ? state.verification
            : action.verification,
      };
    case "event-received":
      return state.events.some((event) => event.id === action.event.id)
        ? state
        : {
            ...state,
            events: sortEvents([action.event, ...state.events]).slice(0, 250),
          };
    case "approval-resolved":
      return {
        ...state,
        approvals: upsertById(state.approvals, action.approval),
      };
    case "memory-refreshed":
      return { ...state, memoryPages: action.pages };
    case "view-selected":
      return { ...state, view: action.view, commandOpen: false };
    case "stream-status":
      return { ...state, streamStatus: action.status };
    case "busy":
      return { ...state, busy: action.busy };
    case "error":
      return {
        ...state,
        error: action.message,
        busy: action.message ? null : state.busy,
      };
    case "toggle-inspector":
      return { ...state, inspectorOpen: !state.inspectorOpen };
    case "command-open":
      return { ...state, commandOpen: action.open };
  }
}

export type GoalAction = "create" | "compile" | "run" | "cancel" | "none";

export function nextGoalAction(goal: GoalView | null): GoalAction {
  if (!goal) return "create";
  const status = canonicalState(goal.status);
  if (status === "draft") return "compile";
  if (status === "compiled") return "run";
  if (
    status === "running" ||
    status === "queued" ||
    status === "scheduled" ||
    status === "waiting-approval" ||
    status === "awaiting-approval" ||
    status === "verifying"
  )
    return "cancel";
  return "create";
}

export function goalProgress(status: string): number {
  const values: Record<string, number> = {
    draft: 8,
    compiled: 22,
    queued: 30,
    scheduled: 30,
    running: 56,
    "waiting-approval": 68,
    "awaiting-approval": 68,
    verifying: 86,
    completed: 100,
    failed: 100,
    cancelled: 100,
  };
  return values[canonicalState(status)] ?? 12;
}

export function canonicalState(value: string | undefined): string {
  return String(value ?? "unknown")
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replaceAll("_", "-")
    .toLowerCase();
}

function upsertById<T extends { id: string }>(items: T[], item: T): T[] {
  return [item, ...items.filter((existing) => existing.id !== item.id)];
}

function sortEvents(events: JournalEventView[]): JournalEventView[] {
  return [...events].sort(
    (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp),
  );
}
