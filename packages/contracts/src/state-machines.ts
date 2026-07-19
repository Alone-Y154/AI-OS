import type { AgentState } from "./agent.js";
import type { GoalStatus } from "./goal.js";
import type { TaskState } from "./task.js";

export const GoalStatusTransitions: Readonly<
  Record<GoalStatus, readonly GoalStatus[]>
> = {
  draft: ["compiled", "cancelled"],
  compiled: ["scheduled", "failed", "cancelled"],
  scheduled: ["running", "failed", "cancelled"],
  running: ["awaiting_approval", "verifying", "failed", "cancelled"],
  awaiting_approval: ["running", "failed", "cancelled"],
  verifying: ["running", "completed", "failed", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

export const AgentStateTransitions: Readonly<
  Record<AgentState, readonly AgentState[]>
> = {
  created: ["waiting", "ready", "failed", "cancelled"],
  waiting: ["ready", "blocked", "failed", "cancelled"],
  ready: ["running", "failed", "cancelled"],
  running: [
    "blocked",
    "awaiting_approval",
    "verifying",
    "completed",
    "failed",
    "cancelled",
  ],
  blocked: ["waiting", "ready", "failed", "cancelled"],
  awaiting_approval: ["running", "failed", "cancelled"],
  verifying: ["running", "completed", "failed", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

export const TaskStateTransitions: Readonly<
  Record<TaskState, readonly TaskState[]>
> = {
  pending: ["blocked", "ready", "cancelled"],
  blocked: ["pending", "ready", "failed", "cancelled"],
  ready: ["running", "failed", "cancelled"],
  running: [
    "blocked",
    "awaiting_approval",
    "verifying",
    "completed",
    "failed",
    "cancelled",
  ],
  awaiting_approval: ["running", "failed", "cancelled"],
  verifying: ["running", "completed", "failed", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

export function isValidGoalTransition(
  from: GoalStatus,
  to: GoalStatus,
): boolean {
  return GoalStatusTransitions[from].includes(to);
}

export function isValidAgentTransition(
  from: AgentState,
  to: AgentState,
): boolean {
  return AgentStateTransitions[from].includes(to);
}

export function isValidTaskTransition(from: TaskState, to: TaskState): boolean {
  return TaskStateTransitions[from].includes(to);
}
