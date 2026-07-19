import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  AlphaAgentListResultSchema,
  AlphaApprovalListResultSchema,
  AlphaApprovalSimulateDecisionResultSchema,
  AlphaArtifactListResultSchema,
  AlphaCapabilityListResultSchema,
  AlphaDemoStartResultSchema,
  AlphaEventPollResultSchema,
  AlphaGoalCancelResultSchema,
  AlphaGoalCompileResultSchema,
  AlphaGoalCreateResultSchema,
  AlphaGoalDetailResultSchema,
  AlphaGoalGetResultSchema,
  AlphaGoalListResultSchema,
  AlphaGoalRunResultSchema,
  AlphaMemoryGetResultSchema,
  AlphaMemoryListResultSchema,
  AlphaModelListResultSchema,
  AlphaSystemHealthResultSchema,
  AlphaTaskListResultSchema,
  AlphaWorkspaceGetResultSchema,
  type AlphaAgentListResult,
  type AlphaApprovalListResult,
  type AlphaApprovalSimulateDecisionResult,
  type AlphaArtifactListResult,
  type AlphaCapabilityListResult,
  type AlphaDemoStartResult,
  type AlphaEventPollResult,
  type AlphaGoalCancelResult,
  type AlphaGoalCompileResult,
  type AlphaGoalCreateResult,
  type AlphaGoalDetailResult,
  type AlphaGoalGetResult,
  type AlphaGoalListResult,
  type AlphaGoalRunResult,
  type AlphaIpcErrorCode,
  type AlphaMemoryGetResult,
  type AlphaMemoryListResult,
  type AlphaModelListResult,
  type AlphaSystemHealthResult,
  type AlphaTaskListResult,
  type AlphaWorkspaceGetResult,
} from "@aether-os/contracts";

export type AlphaUiMethod =
  | "system.health"
  | "demo.start"
  | "goal.create"
  | "goal.list"
  | "goal.get"
  | "goal.detail"
  | "goal.compile"
  | "goal.run"
  | "goal.cancel"
  | "event.poll"
  | "task.list"
  | "agent.list"
  | "artifact.list"
  | "workspace.get"
  | "memory.list"
  | "memory.get"
  | "capability.list"
  | "approval.list"
  | "approval.simulateDecision"
  | "model.list";

export interface AlphaParamsByMethod {
  "system.health": Record<string, never>;
  "demo.start": Record<string, never>;
  "goal.create": { intent: string };
  "goal.list": { limit: number; cursor?: string };
  "goal.get": { goalId: string };
  "goal.detail": { goalId: string };
  "goal.compile": { goalId: string };
  "goal.run": { goalId: string };
  "goal.cancel": { goalId: string; reason: string };
  "event.poll": { goalId: string; afterSequence: number; limit: number };
  "task.list": { goalId: string };
  "agent.list": { goalId: string };
  "artifact.list": { goalId: string };
  "workspace.get": { goalId: string };
  "memory.list": { limit: number };
  "memory.get": {
    address: string;
    goalId: string;
    agentId: string;
    purpose: string;
  };
  "capability.list": Record<string, never>;
  "approval.list": { goalId?: string };
  "approval.simulateDecision": {
    approvalId: string;
    outcome: "approved" | "rejected";
    reason?: string;
  };
  "model.list": Record<string, never>;
}

export interface AlphaResultByMethod {
  "system.health": AlphaSystemHealthResult;
  "demo.start": AlphaDemoStartResult;
  "goal.create": AlphaGoalCreateResult;
  "goal.list": AlphaGoalListResult;
  "goal.get": AlphaGoalGetResult;
  "goal.detail": AlphaGoalDetailResult;
  "goal.compile": AlphaGoalCompileResult;
  "goal.run": AlphaGoalRunResult;
  "goal.cancel": AlphaGoalCancelResult;
  "event.poll": AlphaEventPollResult;
  "task.list": AlphaTaskListResult;
  "agent.list": AlphaAgentListResult;
  "artifact.list": AlphaArtifactListResult;
  "workspace.get": AlphaWorkspaceGetResult;
  "memory.list": AlphaMemoryListResult;
  "memory.get": AlphaMemoryGetResult;
  "capability.list": AlphaCapabilityListResult;
  "approval.list": AlphaApprovalListResult;
  "approval.simulateDecision": AlphaApprovalSimulateDecisionResult;
  "model.list": AlphaModelListResult;
}

interface ContractSchema<T> {
  safeParse: (
    input: unknown,
  ) =>
    { success: true; data: T } | { success: false; error: { issues: unknown } };
}

const resultSchemas: {
  [Method in AlphaUiMethod]: ContractSchema<AlphaResultByMethod[Method]>;
} = {
  "system.health": AlphaSystemHealthResultSchema,
  "demo.start": AlphaDemoStartResultSchema,
  "goal.create": AlphaGoalCreateResultSchema,
  "goal.list": AlphaGoalListResultSchema,
  "goal.get": AlphaGoalGetResultSchema,
  "goal.detail": AlphaGoalDetailResultSchema,
  "goal.compile": AlphaGoalCompileResultSchema,
  "goal.run": AlphaGoalRunResultSchema,
  "goal.cancel": AlphaGoalCancelResultSchema,
  "event.poll": AlphaEventPollResultSchema,
  "task.list": AlphaTaskListResultSchema,
  "agent.list": AlphaAgentListResultSchema,
  "artifact.list": AlphaArtifactListResultSchema,
  "workspace.get": AlphaWorkspaceGetResultSchema,
  "memory.list": AlphaMemoryListResultSchema,
  "memory.get": AlphaMemoryGetResultSchema,
  "capability.list": AlphaCapabilityListResultSchema,
  "approval.list": AlphaApprovalListResultSchema,
  "approval.simulateDecision": AlphaApprovalSimulateDecisionResultSchema,
  "model.list": AlphaModelListResultSchema,
};

type NativeInvoke = <T>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;

export class AlphaBridgeError extends Error {
  readonly code:
    AlphaIpcErrorCode | "desktop_bridge_error" | "invalid_response";
  readonly details: unknown;

  constructor(
    code: AlphaBridgeError["code"],
    message: string,
    details: unknown = {},
  ) {
    super(message);
    this.name = "AlphaBridgeError";
    this.code = code;
    this.details = details;
  }
}

export class AlphaBridge {
  constructor(private readonly nativeInvoke: NativeInvoke = invoke) {}

  async call<Method extends AlphaUiMethod>(
    method: Method,
    params: AlphaParamsByMethod[Method],
  ): Promise<AlphaResultByMethod[Method]> {
    let raw: unknown;
    try {
      raw = await this.nativeInvoke<unknown>("phase1_invoke", {
        request: { method, params },
      });
    } catch (error) {
      throw normalizeBridgeError(error);
    }

    const parsed = resultSchemas[method].safeParse(raw);
    if (!parsed.success) {
      throw new AlphaBridgeError(
        "invalid_response",
        `The native bridge returned an invalid ${method} result.`,
        { issues: parsed.error.issues },
      );
    }
    return parsed.data;
  }
}

export const NATIVE_ALPHA_MODE = isTauri();
export const alphaBridge = NATIVE_ALPHA_MODE ? new AlphaBridge() : null;

function normalizeBridgeError(error: unknown): AlphaBridgeError {
  if (error instanceof AlphaBridgeError) return error;
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    const code =
      typeof record.code === "string" ? record.code : "desktop_bridge_error";
    const message =
      typeof record.message === "string"
        ? record.message
        : "The packaged desktop bridge could not complete the request.";
    return new AlphaBridgeError(
      isKnownErrorCode(code) ? code : "desktop_bridge_error",
      message,
      record.details ?? {},
    );
  }
  return new AlphaBridgeError(
    "desktop_bridge_error",
    error instanceof Error
      ? error.message
      : "The packaged desktop bridge could not complete the request.",
  );
}

function isKnownErrorCode(value: string): value is AlphaIpcErrorCode {
  return [
    "invalid_request",
    "unsupported_version",
    "method_not_allowed",
    "not_found",
    "conflict",
    "quota_exceeded",
    "alpha_non_authoritative",
    "internal_error",
  ].includes(value);
}
