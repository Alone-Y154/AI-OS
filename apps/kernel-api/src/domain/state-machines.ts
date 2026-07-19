import {
  AgentStateTransitions,
  GoalStatusTransitions,
  TaskStateTransitions,
  type AgentState,
  type GoalStatus,
  type TaskState,
} from "@aether-os/contracts";
import { KernelError } from "../errors.js";

export type GoalState = GoalStatus;
export type { AgentState, TaskState };

function assertTransition<TState extends string>(
  machine: Readonly<Record<TState, readonly TState[]>>,
  entity: string,
  from: TState,
  to: TState,
): void {
  const allowed = machine[from];
  if (!allowed.includes(to)) {
    throw new KernelError(
      "INVALID_STATE_TRANSITION",
      `Cannot transition ${entity} from '${from}' to '${to}'`,
      409,
      { entity, from, to, allowed: [...allowed] },
    );
  }
}

export function assertGoalTransition(from: GoalStatus, to: GoalStatus): void {
  assertTransition(GoalStatusTransitions, "goal", from, to);
}

export function assertAgentTransition(from: AgentState, to: AgentState): void {
  assertTransition(AgentStateTransitions, "agent", from, to);
}

export function assertTaskTransition(from: TaskState, to: TaskState): void {
  assertTransition(TaskStateTransitions, "task", from, to);
}

export function isTerminalState(state: string): boolean {
  return state === "completed" || state === "failed" || state === "cancelled";
}
