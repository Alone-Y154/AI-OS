import type {
  AgentProcess,
  Artifact,
  CompletionCriterion,
  GoalContract,
  JsonObject,
  TaskNode,
  VerificationCheck,
  VerificationResult,
} from "@aether-os/contracts";
import { ArtifactStore } from "../artifacts/artifact-store.js";
import { CapabilityKernel } from "../capabilities/capabilities.js";
import type { ApprovalRequestRecord } from "../capabilities/policy.js";
import { EventJournal, type KernelJournalEvent } from "../events/journal.js";
import { KernelStore } from "../persistence/store.js";
import { id, now, sha256 } from "../util.js";

function check(
  kind: VerificationCheck["kind"],
  description: string,
  passed: boolean,
  evidence: JsonObject,
): VerificationCheck {
  return {
    id: id("check"),
    kind,
    description,
    required: true,
    status: passed ? "passed" : "failed",
    message: passed
      ? "Deterministic check passed"
      : "Required deterministic check failed",
    evidence,
    checkedAt: now(),
  };
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replaceAll(/[^a-z0-9]+/g, "");
}

function artifactMatchesTarget(artifact: Artifact, target: string): boolean {
  const normalizedTarget = normalize(target);
  if (normalizedTarget.length === 0) return false;
  return [
    artifact.id,
    artifact.name,
    artifact.kind,
    String(artifact.metadata.outputKey ?? ""),
  ].some((candidate) => normalize(candidate) === normalizedTarget);
}

function criterionPassed(
  criterion: CompletionCriterion,
  goal: GoalContract,
  artifacts: Artifact[],
  approvals: ApprovalRequestRecord[],
  events: KernelJournalEvent[],
  structuralChecksPassed: boolean,
): { passed: boolean; evidence: JsonObject } {
  if (criterion.kind === "artifact_exists") {
    const targets =
      criterion.target
        ?.split(",")
        .map((target) => target.trim())
        .filter(Boolean) ?? [];
    const matchedTargets = targets.filter((target) =>
      artifacts.some((artifact) => artifactMatchesTarget(artifact, target)),
    );
    return {
      passed: targets.length > 0 && matchedTargets.length === targets.length,
      evidence: {
        targets,
        matchedTargets,
        artifactIds: artifacts.map(({ id: artifactId }) => artifactId),
      },
    };
  }
  if (criterion.kind === "event_observed") {
    const matched = criterion.target
      ? events.some(({ type }) => type === criterion.target)
      : false;
    return {
      passed: matched,
      evidence: { targetEvent: criterion.target, matched },
    };
  }
  if (criterion.kind === "state_matches") {
    const matched =
      criterion.target === goal.status ||
      (criterion.target === "completed" && goal.status === "verifying");
    return {
      passed: matched,
      evidence: { targetState: criterion.target, currentState: goal.status },
    };
  }
  if (criterion.kind === "approval_resolved") {
    const relevant = criterion.target
      ? approvals.filter(
          (approval) =>
            approval.id === criterion.target ||
            approval.capabilityId === criterion.target ||
            normalize(approval.capabilityId).includes(
              normalize(criterion.target ?? ""),
            ),
        )
      : [];
    const passed =
      criterion.target !== null &&
      relevant.length > 0 &&
      relevant.every(
        ({ status }) => status === "approved" || status === "rejected",
      );
    return {
      passed,
      evidence: {
        approvalIds: relevant.map(({ id: approvalId, status }) => ({
          approvalId,
          status,
        })),
      },
    };
  }
  if (criterion.kind === "deterministic_check") {
    return {
      passed: structuralChecksPassed,
      evidence: { structuralChecksPassed },
    };
  }
  // Required manual criteria deliberately cannot be self-certified.
  return { passed: false, evidence: { reason: "manual_authority_required" } };
}

export class DeterministicVerifier {
  constructor(
    private readonly store: KernelStore,
    private readonly artifacts: ArtifactStore,
    private readonly journal: EventJournal,
    private readonly capabilities: CapabilityKernel,
  ) {}

  run(goal: GoalContract): VerificationResult {
    const startedAt = now();
    this.journal.record(goal.id, "verification.started", {
      goalId: goal.id,
      verifierId: "kernel.deterministic-verifier",
    });
    const tasks = this.store.listTasks<TaskNode>(goal.id);
    const agents = this.store.listAgents<AgentProcess>(goal.id);
    const artifactViews = this.artifacts.listViews(goal.id);
    const artifacts = artifactViews.map(({ artifact }) => artifact);
    const contentByArtifactId = new Map(
      artifactViews.map(({ artifact, content }) => [
        artifact.id,
        content.content,
      ]),
    );
    const approvals = this.store.listApprovals<ApprovalRequestRecord>({
      goalId: goal.id,
    });
    const events = this.journal.listAll(goal.id);
    const taskOutputFailures = tasks.flatMap((task) => {
      const taskArtifacts = artifacts.filter(
        ({ sourceTaskId }) => sourceTaskId === task.id,
      );
      return task.outputContract.artifactKinds.flatMap((kind) => {
        const candidates = taskArtifacts.filter(
          (artifact) => artifact.kind === kind,
        );
        if (candidates.length === 0)
          return [
            { taskId: task.id, artifactKind: kind, reason: "missing_artifact" },
          ];
        const valid = candidates.some((artifact) => {
          const contentValue = contentByArtifactId.get(artifact.id);
          const content =
            typeof contentValue === "string"
              ? contentValue
              : JSON.stringify(contentValue);
          if (content.length === 0) return false;
          if (artifact.contentHash !== `sha256:${sha256(content)}`)
            return false;
          if (artifact.sizeBytes !== Buffer.byteLength(content, "utf8"))
            return false;
          const schema = task.outputContract.schema;
          if (!schema) return true;
          if (schema.type === "string") {
            const minimum =
              typeof schema.minLength === "number" ? schema.minLength : 1;
            return (
              typeof contentValue === "string" && content.length >= minimum
            );
          }
          if (schema.type === "object") {
            try {
              const decoded = JSON.parse(content) as Record<string, unknown>;
              if (
                !decoded ||
                typeof decoded !== "object" ||
                Array.isArray(decoded)
              )
                return false;
              const required = Array.isArray(schema.required)
                ? schema.required.filter(
                    (value): value is string => typeof value === "string",
                  )
                : [];
              return required.every((property) =>
                Object.hasOwn(decoded, property),
              );
            } catch {
              return false;
            }
          }
          return true;
        });
        return valid
          ? []
          : [
              {
                taskId: task.id,
                artifactKind: kind,
                reason: "content_or_schema_invalid",
              },
            ];
      });
    });
    const incompleteTasks = tasks.filter(({ state }) => state !== "completed");
    const incompleteAgents = agents.filter(
      ({ state }) => state !== "completed",
    );
    const missingGrants = tasks.flatMap((task) =>
      task.requiredCapabilities
        .filter((capabilityId) => {
          if (!task.assignedAgentId) return true;
          try {
            this.capabilities.assertGranted(
              task.assignedAgentId,
              capabilityId,
              { goalId: goal.id, taskId: task.id },
            );
            return false;
          } catch {
            return true;
          }
        })
        .map((capabilityId) => ({
          taskId: task.id,
          agentId: task.assignedAgentId,
          capabilityId,
        })),
    );
    const provenanceFailures = artifacts.flatMap((artifact) => {
      if (!artifact.sourceTaskId) return [];
      const task = tasks.find(
        ({ id: taskId }) => taskId === artifact.sourceTaskId,
      );
      const valid =
        task &&
        artifact.parentGoalId === goal.id &&
        artifact.producingAgentId === task.assignedAgentId &&
        artifact.provenance.sourceIds.includes(task.id) &&
        artifact.provenance.contextAddresses.every((address) =>
          Boolean(this.store.getContextPage(address)),
        );
      return valid
        ? []
        : [{ artifactId: artifact.id, sourceTaskId: artifact.sourceTaskId }];
    });
    const pageFaults = events.filter(
      ({ type }) => type === "context.page_faulted",
    );
    const pageFaultResolutions = events.filter(
      ({ type, payload }) =>
        type === "context.page_fault_resolved" &&
        Array.isArray(payload.resolvedAddresses) &&
        payload.resolvedAddresses.length > 0,
    );
    const allowedContextReads = events.filter(
      ({ type, payload }) =>
        type === "context.read" && payload.policyDecision === "allowed",
    );
    const pendingApprovals = approvals.filter(
      ({ status }) => status === "pending",
    );
    const approvalCorrelationFailures: Array<{
      approvalId: string;
      reason: string;
    }> = [];
    for (const approval of approvals.filter(
      ({ status }) => status === "approved" || status === "rejected",
    )) {
      const matchingInvocations = events.filter(
        ({ type, payload }) =>
          type === "capability.invoked" && payload.approvalId === approval.id,
      );
      if (approval.status === "approved") {
        const compliantInvocation = matchingInvocations.some(
          ({ payload }) =>
            payload.capabilityId === approval.capabilityId &&
            payload.agentId === approval.requestingAgentId &&
            payload.externalSideEffectPerformed === false,
        );
        if (!compliantInvocation)
          approvalCorrelationFailures.push({
            approvalId: approval.id,
            reason: "approved_without_correlated_dry_run",
          });
      } else if (matchingInvocations.length > 0) {
        approvalCorrelationFailures.push({
          approvalId: approval.id,
          reason: "rejected_but_invoked",
        });
      }
    }
    const highRiskCapabilities = new Set(
      this.store
        .listCapabilities<{ id: string; riskClass: string }>()
        .filter(
          ({ riskClass }) => riskClass === "high" || riskClass === "critical",
        )
        .map(({ id: capabilityId }) => capabilityId),
    );
    const requiredHighRiskTasks = tasks.filter((task) =>
      task.requiredCapabilities.some((capabilityId) =>
        highRiskCapabilities.has(capabilityId),
      ),
    );
    const missingApprovalTasks = requiredHighRiskTasks.filter(
      (task) =>
        !approvals.some(
          (approval) =>
            approval.requestingAgentId === task.assignedAgentId &&
            task.requiredCapabilities.includes(approval.capabilityId) &&
            (approval.status === "approved" || approval.status === "rejected"),
        ),
    );

    const outputContractChecks = tasks.map((task) => {
      const failures = taskOutputFailures.filter(
        (failure) => failure.taskId === task.id,
      );
      return check(
        "output_contract",
        `Task output content and schema are valid: ${task.title}`,
        failures.length === 0,
        { taskId: task.id, failures },
      );
    });
    const structuralChecks: VerificationCheck[] = [
      ...outputContractChecks,
      check(
        "state_consistency",
        "Every task reached completed",
        incompleteTasks.length === 0,
        {
          incompleteTasks: incompleteTasks.map(({ id: taskId, state }) => ({
            taskId,
            state,
          })),
        },
      ),
      check(
        "state_consistency",
        "Every agent reached completed",
        incompleteAgents.length === 0,
        {
          incompleteAgents: incompleteAgents.map(({ id: agentId, state }) => ({
            agentId,
            state,
          })),
        },
      ),
      check(
        "permission_compliance",
        "Every task capability has an active explicit grant",
        missingGrants.length === 0,
        {
          missingGrants,
        },
      ),
      check(
        "context_provenance",
        "Every task artifact retains valid task, agent, goal, and context provenance",
        provenanceFailures.length === 0,
        {
          provenanceFailures,
        },
      ),
      check(
        "context_provenance",
        "A semantic page fault resolved to at least one authorized context read",
        pageFaults.length > 0 &&
          pageFaultResolutions.length > 0 &&
          allowedContextReads.length > 0,
        {
          pageFaultCount: pageFaults.length,
          resolvedFaultCount: pageFaultResolutions.length,
          allowedReadCount: allowedContextReads.length,
        },
      ),
      check(
        "approval_requirement",
        "Every required high-risk action has a decided and invocation-correlated approval",
        pendingApprovals.length === 0 &&
          missingApprovalTasks.length === 0 &&
          approvalCorrelationFailures.length === 0,
        {
          pendingApprovalIds: pendingApprovals.map(
            ({ id: approvalId }) => approvalId,
          ),
          missingApprovalTaskIds: missingApprovalTasks.map(
            ({ id: taskId }) => taskId,
          ),
          approvalCorrelationFailures,
        },
      ),
    ];
    const structuralChecksPassed = structuralChecks.every(
      ({ status }) => status === "passed",
    );
    const criterionChecks = goal.completionCriteria.map((criterion) => {
      const evaluation = criterionPassed(
        criterion,
        goal,
        artifacts,
        approvals,
        events,
        structuralChecksPassed,
      );
      return check(
        "completion_criterion",
        criterion.description,
        evaluation.passed,
        {
          criterionId: criterion.id,
          criterionKind: criterion.kind,
          ...evaluation.evidence,
        },
      );
    });
    const checks = [...structuralChecks, ...criterionChecks];
    const passed = checks.every(
      (candidate) => !candidate.required || candidate.status === "passed",
    );
    const result: VerificationResult = {
      id: id("verification"),
      goalId: goal.id,
      subjectType: "goal",
      subjectId: goal.id,
      status: passed ? "passed" : "failed",
      checks,
      verifier: {
        id: "kernel.deterministic-verifier",
        kind: "deterministic",
        modelProviderId: null,
        modelId: null,
      },
      summary: passed
        ? "All required contract-derived deterministic checks passed; the goal may complete."
        : "One or more contract-derived required checks failed; the goal must not complete.",
      metadata: {
        algorithm: "aether-verifier-v2",
        independentFromProducingAgents: true,
      },
      startedAt,
      completedAt: now(),
    };
    this.store.putVerification(result);
    for (const artifact of artifacts.filter(
      ({ sourceTaskId }) => sourceTaskId !== null,
    )) {
      this.artifacts.markVerification(
        goal.id,
        artifact.id,
        passed ? "passed" : "failed",
      );
    }
    const resultArtifact = this.artifacts.create({
      goalId: goal.id,
      kind: "verification_result",
      name: "Deterministic verification result",
      description:
        "Independent kernel verification evidence derived from persisted contracts",
      contentType: "application/json",
      content: JSON.stringify(result, null, 2),
      metadata: { verificationId: result.id, status: result.status },
    });
    this.artifacts.markVerification(
      goal.id,
      resultArtifact.id,
      result.status === "passed" ? "passed" : "failed",
    );
    this.journal.record(goal.id, "verification.completed", {
      verificationId: result.id,
      status: result.status,
      requiredChecks: checks.length,
      failedCheckIds: checks
        .filter(({ status }) => status === "failed")
        .map(({ id: checkId }) => checkId),
    });
    return result;
  }
}
