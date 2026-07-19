import {
  AgentProcessSchema,
  ApprovalRequestSchema,
  GoalContractSchema,
  TaskNodeSchema,
  type AgentProcess,
  type ApprovalPolicy,
  type ApprovalRequest,
  type GoalContract,
  type JsonObject,
  type PrivacyClassification,
  type RiskClass,
  type TaskNode,
} from "@aether-os/contracts";
import {
  assertAgentTransition,
  assertGoalTransition,
  assertTaskTransition,
} from "../domain/state-machines.js";
import { KernelError } from "../errors.js";
import { EventJournal } from "../events/journal.js";
import { KernelStore } from "../persistence/store.js";
import { id, now } from "../util.js";
import {
  CapabilityKernel,
  type CapabilityManifestRecord,
} from "./capabilities.js";

export interface PolicyEvaluation {
  decision: "permit" | "require_approval" | "deny";
  reason: string;
  riskClass: CapabilityManifestRecord["riskClass"];
}

export type ApprovalRequestRecord = ApprovalRequest;

const APPROVAL_ACTIONS = new Set<CapabilityManifestRecord["actionClass"]>([
  "external_write",
  "destructive",
  "financial",
  "credential_access",
  "production_deployment",
  "privacy_sensitive_access",
]);

export function approvalRequiredByPolicy(
  policy: ApprovalPolicy,
  riskClass: RiskClass,
  actionClass: CapabilityManifestRecord["actionClass"],
): boolean {
  const riskRank = { low: 0, medium: 1, high: 2, critical: 3 } as const;
  return (
    policy.mode === "explicit" ||
    policy.requireApprovalFor.includes(actionClass) ||
    (policy.mode === "risk_based" &&
      riskRank[riskClass] >= riskRank[policy.minimumRisk])
  );
}

export function remoteInferenceApprovalRequired(
  policy: ApprovalPolicy,
  classification: PrivacyClassification,
  redacted: boolean,
): boolean {
  const sensitive =
    classification === "confidential" || classification === "restricted";
  const riskClass: RiskClass = sensitive && !redacted ? "high" : "medium";
  return (
    approvalRequiredByPolicy(policy, riskClass, "external_write") ||
    (sensitive &&
      approvalRequiredByPolicy(policy, riskClass, "privacy_sensitive_access"))
  );
}

function normalizeApprovalText(value: string): string {
  return value.trim().replaceAll(/\s+/g, " ");
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function sameApprovalContext(
  approval: ApprovalRequestRecord,
  input: Pick<
    ApprovalRequestRecord,
    "requestedAction" | "reason" | "inputs" | "expectedEffect"
  >,
): boolean {
  return (
    normalizeApprovalText(approval.requestedAction) ===
      normalizeApprovalText(input.requestedAction) &&
    normalizeApprovalText(approval.reason) ===
      normalizeApprovalText(input.reason) &&
    canonicalJson(approval.inputs) === canonicalJson(input.inputs) &&
    normalizeApprovalText(approval.expectedEffect) ===
      normalizeApprovalText(input.expectedEffect)
  );
}

export class PolicyKernel {
  constructor(
    private readonly store: KernelStore,
    private readonly capabilities: CapabilityKernel,
    private readonly journal: EventJournal,
  ) {}

  evaluate(agentId: string, capabilityId: string): PolicyEvaluation {
    const agent = this.store.getAgent<AgentProcess>(agentId);
    const goal = this.store.getGoal<GoalContract>(agent.parentGoalId);
    this.capabilities.assertGranted(agentId, capabilityId, {
      goalId: goal.id,
      taskId: agent.assignedTaskId,
    });
    const capability = this.capabilities.get(capabilityId);
    if (capability.availability !== "available") {
      return {
        decision: "deny",
        reason: `Capability provider is ${capability.availability}`,
        riskClass: capability.riskClass,
      };
    }
    const policyRequires = approvalRequiredByPolicy(
      goal.approvalPolicy,
      capability.riskClass,
      capability.actionClass,
    );
    if (
      capability.confirmation.required ||
      APPROVAL_ACTIONS.has(capability.actionClass) ||
      policyRequires
    ) {
      return {
        decision: "require_approval",
        reason: `${capability.actionClass} actions require an independent user decision`,
        riskClass: capability.riskClass,
      };
    }
    return {
      decision: "permit",
      reason: "Explicit grant and local-safe policy permit this action",
      riskClass: capability.riskClass,
    };
  }

  requestApproval(input: {
    goalId: string;
    agentId: string;
    capabilityId: string;
    requestedAction: string;
    reason: string;
    inputs: JsonObject;
    expectedEffect: string;
  }): ApprovalRequestRecord {
    const agent = this.store.getAgent<AgentProcess>(input.agentId);
    if (agent.parentGoalId !== input.goalId) {
      throw new KernelError(
        "POLICY_DENIED",
        "Requesting agent is outside the relevant goal",
        403,
      );
    }
    const goal = this.store.getGoal<GoalContract>(input.goalId);
    const evaluation = this.evaluate(input.agentId, input.capabilityId);
    if (evaluation.decision === "deny") {
      throw new KernelError("POLICY_DENIED", evaluation.reason, 403);
    }
    if (evaluation.decision !== "require_approval") {
      throw new KernelError(
        "CONFLICT",
        "This capability does not require approval",
        409,
      );
    }
    const capability = this.capabilities.get(input.capabilityId);
    const existing = this.store
      .listApprovals<ApprovalRequestRecord>({
        goalId: input.goalId,
        status: "pending",
      })
      .map((candidate) => ApprovalRequestSchema.parse(candidate))
      .find(
        (approval) =>
          approval.requestingAgentId === input.agentId &&
          approval.capabilityId === input.capabilityId,
      );
    if (existing) {
      if (
        existing.capabilityVersion === capability.version &&
        sameApprovalContext(existing, input)
      )
        return existing;
      throw new KernelError(
        "CONFLICT",
        "A materially different approval request is already pending for this agent and capability",
        409,
        { existingApprovalId: existing.id },
      );
    }

    const timestamp = now();
    const approval = ApprovalRequestSchema.parse({
      id: id("approval"),
      goalId: input.goalId,
      requestingAgentId: input.agentId,
      capabilityId: input.capabilityId,
      capabilityVersion: capability.version,
      requestedAction: input.requestedAction,
      reason: input.reason,
      inputs: input.inputs,
      expectedEffect: input.expectedEffect,
      riskClass: evaluation.riskClass,
      actionClass: capability.actionClass,
      reversible: capability.supportsRollback,
      rollbackPlan: capability.supportsRollback
        ? "Kernel provider rollback contract"
        : null,
      status: "pending",
      decision: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      expiresAt:
        goal.approvalPolicy.approvalTimeoutSeconds === null
          ? null
          : new Date(
              Date.now() + goal.approvalPolicy.approvalTimeoutSeconds * 1_000,
            ).toISOString(),
    });
    this.store.putApproval(approval);
    this.journal.record(input.goalId, "approval.requested", {
      approvalId: approval.id,
      agentId: input.agentId,
      capabilityId: input.capabilityId,
      riskClass: approval.riskClass,
      actionClass: approval.actionClass,
      expectedEffect: input.expectedEffect,
    });
    return approval;
  }

  decide(
    approvalId: string,
    decision: "approved" | "rejected",
    decidedBy: string,
    reason: string | null = null,
  ): ApprovalRequestRecord {
    const result = this.store.transaction<{
      approval: ApprovalRequestRecord;
      expired: boolean;
    }>(() => {
      const approval = ApprovalRequestSchema.parse(
        this.store.getApproval<ApprovalRequestRecord>(approvalId),
      );
      const goal = this.store.getGoal<GoalContract>(approval.goalId);
      if (
        approval.status === "pending" &&
        approval.expiresAt !== null &&
        Date.parse(approval.expiresAt) <= Date.now()
      ) {
        const timestamp = now();
        const expired = ApprovalRequestSchema.parse({
          ...approval,
          status: "expired",
          decision: null,
          updatedAt: timestamp,
        });
        this.store.putApproval(expired);
        this.journal.record(expired.goalId, "approval.decided", {
          approvalId,
          decision: "expired",
          reason: "Approval timeout elapsed before a user decision",
        });
        for (const task of this.store
          .listTasks<TaskNode>(goal.id)
          .filter(
            ({ assignedAgentId, state }) =>
              assignedAgentId === approval.requestingAgentId &&
              state === "awaiting_approval",
          )) {
          assertTaskTransition(task.state, "failed");
          const failedTask = TaskNodeSchema.parse({
            ...task,
            state: "failed",
            blockedReason: "Required approval expired before a decision",
            completedAt: timestamp,
            updatedAt: timestamp,
          });
          this.store.putTask(
            failedTask,
            this.store
              .listTasks<TaskNode>(goal.id)
              .findIndex(({ id }) => id === task.id),
          );
          this.journal.record(
            goal.id,
            "task.state_changed",
            {
              taskId: task.id,
              from: task.state,
              to: "failed",
              reason: "approval_expired",
            },
            {
              aggregateType: "task",
              aggregateId: task.id,
              taskId: task.id,
              agentId: task.assignedAgentId,
            },
          );
        }
        const agent = this.store.getAgent<AgentProcess>(
          approval.requestingAgentId,
        );
        if (agent.state === "awaiting_approval") {
          assertAgentTransition(agent.state, "failed");
          const failedAgent = AgentProcessSchema.parse({
            ...agent,
            state: "failed",
            failureReason: "Required approval expired before a decision",
            completedAt: timestamp,
            updatedAt: timestamp,
          });
          this.store.putAgent(failedAgent);
          this.journal.record(
            goal.id,
            "agent.state_changed",
            {
              agentId: agent.id,
              taskId: agent.assignedTaskId,
              from: agent.state,
              to: "failed",
              reason: "approval_expired",
            },
            {
              aggregateType: "agent",
              aggregateId: agent.id,
              agentId: agent.id,
              taskId: agent.assignedTaskId,
            },
          );
        }
        if (goal.status === "awaiting_approval") {
          assertGoalTransition(goal.status, "failed");
          const failedGoal = GoalContractSchema.parse({
            ...goal,
            status: "failed",
            failureReason: "Required approval expired before a decision",
            updatedAt: timestamp,
          });
          this.store.putGoal(failedGoal);
          this.journal.record(
            goal.id,
            "goal.status_changed",
            {
              from: goal.status,
              to: "failed",
              reason: "approval_expired",
            },
            { aggregateType: "goal", aggregateId: goal.id },
          );
        }
        return { approval: expired, expired: true };
      }
      if (
        goal.status === "completed" ||
        goal.status === "failed" ||
        goal.status === "cancelled"
      ) {
        throw new KernelError(
          "CONFLICT",
          `Approval '${approvalId}' belongs to terminal goal '${goal.status}'`,
          409,
          {
            approvalId,
            goalId: goal.id,
            goalStatus: goal.status,
          },
        );
      }
      if (
        approval.status === decision &&
        (goal.status === "awaiting_approval" ||
          goal.status === "running" ||
          goal.status === "verifying")
      ) {
        return { approval, expired: false };
      }
      if (goal.status !== "awaiting_approval") {
        throw new KernelError(
          "CONFLICT",
          `Goal '${goal.id}' is not awaiting an approval decision`,
          409,
          {
            approvalId,
            goalId: goal.id,
            goalStatus: goal.status,
          },
        );
      }
      if (
        !goal.approvalPolicy.allowAgentSelfApproval &&
        decidedBy === approval.requestingAgentId
      ) {
        throw new KernelError(
          "POLICY_DENIED",
          "An agent cannot approve or reject its own high-risk request",
          403,
          {
            approvalId,
            requestingAgentId: approval.requestingAgentId,
            decidedBy,
          },
        );
      }
      if (approval.status !== "pending") {
        throw new KernelError(
          "CONFLICT",
          `Approval '${approvalId}' was already ${approval.status}`,
          409,
          {
            approvalId,
            status: approval.status,
          },
        );
      }
      const timestamp = now();
      const decided = ApprovalRequestSchema.parse({
        ...approval,
        status: decision,
        updatedAt: timestamp,
        decision: {
          outcome: decision,
          decidedBy,
          reason,
          decidedAt: timestamp,
        },
      });
      this.store.putApproval(decided);
      this.journal.record(
        decided.goalId,
        "approval.decided",
        {
          approvalId,
          decision,
          decidedBy,
          reason,
        },
        { actor: { type: "user", id: decidedBy } },
      );
      return { approval: decided, expired: false };
    });
    if (result.expired) {
      throw new KernelError(
        "CONFLICT",
        `Approval '${approvalId}' expired before the decision`,
        409,
        {
          approvalId,
          expiresAt: result.approval.expiresAt,
        },
      );
    }
    return result.approval;
  }

  /** Called inside the scheduler cancellation transaction. */
  cancelPending(goalId: string, reason: string): ApprovalRequestRecord[] {
    const timestamp = now();
    const cancelled = this.store
      .listApprovals<ApprovalRequestRecord>({ goalId, status: "pending" })
      .map((candidate) => ApprovalRequestSchema.parse(candidate))
      .map((approval) => {
        const updated = ApprovalRequestSchema.parse({
          ...approval,
          status: "cancelled",
          decision: null,
          updatedAt: timestamp,
        });
        this.store.putApproval(updated);
        this.journal.record(goalId, "approval.decided", {
          approvalId: updated.id,
          decision: "cancelled",
          reason,
        });
        return updated;
      });
    return cancelled;
  }
}
