import {
  SynthesisPlanSchema,
  SynthesisRequestSchema,
  SynthesisResultSchema,
  SynthesisWorkspaceSchema,
  type AgentProcess,
  type SynthesisPlan,
  type SynthesisRequest,
  type SynthesisResult,
  type SynthesisWorkspace,
} from "@aether-os/contracts";
import { ArtifactStore } from "../artifacts/artifact-store.js";
import { CapabilityKernel } from "../capabilities/capabilities.js";
import {
  approvalRequiredByPolicy,
  remoteInferenceApprovalRequired,
} from "../capabilities/policy.js";
import { KernelError } from "../errors.js";
import { EventJournal } from "../events/journal.js";
import { ModelFabric } from "../models/model-fabric.js";
import { ModelPolicyGuard } from "../models/model-policy.js";
import { KernelStore } from "../persistence/store.js";
import { id, now } from "../util.js";

export interface DryRunSynthesisBundle {
  request: SynthesisRequest;
  plan: SynthesisPlan;
  workspace: SynthesisWorkspace;
  result: SynthesisResult;
}

export class DryRunSynthesizer {
  constructor(
    private readonly store: KernelStore,
    private readonly journal: EventJournal,
    private readonly capabilities: CapabilityKernel,
    private readonly artifacts: ArtifactStore,
    private readonly models: ModelFabric,
    private readonly modelPolicy: ModelPolicyGuard,
  ) {}

  private assertBoundary(request: SynthesisRequest): AgentProcess {
    const goal = this.store.getGoal<
      import("@aether-os/contracts").GoalContract
    >(request.parentGoalId);
    if (goal.status !== "compiled" && goal.status !== "running") {
      throw new KernelError(
        "POLICY_DENIED",
        `Goal '${goal.id}' cannot synthesize from '${goal.status}'`,
        403,
      );
    }
    const agent = this.store.getAgent<AgentProcess>(request.requestedByAgentId);
    if (
      agent.parentGoalId !== request.parentGoalId ||
      agent.state === "completed" ||
      agent.state === "failed" ||
      agent.state === "cancelled"
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        `Agent '${agent.id}' is not active for synthesis`,
        403,
      );
    }
    const task = this.store.getTask<import("@aether-os/contracts").TaskNode>(
      agent.assignedTaskId,
    );
    if (
      task.goalId !== goal.id ||
      task.state === "completed" ||
      task.state === "failed" ||
      task.state === "cancelled"
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        `Task '${task.id}' is not active for synthesis`,
        403,
      );
    }
    this.capabilities.assertGranted(agent.id, "synthesis.dry-run", {
      goalId: request.parentGoalId,
      taskId: agent.assignedTaskId,
    });
    return agent;
  }

  async run(input: SynthesisRequest): Promise<DryRunSynthesisBundle> {
    const request = SynthesisRequestSchema.parse(input);
    if (!request.dryRun) {
      throw new KernelError(
        "POLICY_DENIED",
        "The initial synthesis engine permits dry-run requests only",
        403,
      );
    }
    const agent = this.store.getAgent<AgentProcess>(request.requestedByAgentId);
    if (agent.parentGoalId !== request.parentGoalId) {
      throw new KernelError(
        "POLICY_DENIED",
        "Synthesis agent is outside the parent goal",
        403,
      );
    }
    const goal = this.store.getGoal<
      import("@aether-os/contracts").GoalContract
    >(request.parentGoalId);
    if (
      approvalRequiredByPolicy(
        goal.approvalPolicy,
        "low",
        "local_write_reversible",
      )
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        "The goal approval policy requires a generic approval path before synthesis",
        403,
      );
    }
    const synthesisApprovalRequired = approvalRequiredByPolicy(
      request.approvalPolicy,
      "low",
      "local_write_reversible",
    );
    if (synthesisApprovalRequired) {
      throw new KernelError(
        "POLICY_DENIED",
        "The synthesis request requires approval, but this dry-run route has no request-level approval pipeline",
        403,
      );
    }
    this.assertBoundary(request);
    const provider = this.models.get(agent.modelProfile.providerId);
    if (
      provider.metadata.execution === "remote" &&
      remoteInferenceApprovalRequired(
        goal.approvalPolicy,
        goal.privacyPolicy.classification,
        goal.privacyPolicy.redactBeforeRemote,
      )
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        "Remote synthesis requires a generic pre-execution approval path under this goal policy",
        403,
      );
    }
    if (
      provider.metadata.execution === "remote" &&
      goal.privacyPolicy.redactBeforeRemote
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        "Remote synthesis is denied because the goal requires redaction and the typed plan cannot be safely reconstructed from a redacted response",
        403,
      );
    }
    const estimatedInputTokens = Math.ceil(
      request.requestedCapabilityOrInterface.length / 4,
    );
    this.modelPolicy.assertBeforeRequest(
      goal,
      provider.metadata,
      estimatedInputTokens,
    );
    this.modelPolicy.assertAgentBeforeRequest(
      agent,
      provider.metadata,
      estimatedInputTokens,
    );
    const maxOutputTokens = this.modelPolicy.outputTokenLimit(
      goal,
      agent,
      provider.metadata,
      estimatedInputTokens,
    );
    this.assertBoundary(request);
    this.journal.record(
      request.parentGoalId,
      "synthesis.requested",
      {
        requestId: request.id,
        requestedByAgentId: request.requestedByAgentId,
        dryRun: true,
      },
      {
        aggregateType: "synthesis",
        aggregateId: request.id,
        agentId: agent.id,
      },
    );

    this.assertBoundary(request);
    const specificationArtifact = this.artifacts.create({
      goalId: request.parentGoalId,
      producingAgentId: agent.id,
      kind: "specification",
      name: "Software synthesis specification",
      description:
        "Normalized requirements and security boundaries for an isolated future implementation",
      contentType: "application/json",
      content: JSON.stringify(request, null, 2),
      sourceType: "synthesis",
      metadata: { synthesisRequestId: request.id, dryRun: true },
    });
    const planCandidate: SynthesisPlan = {
      id: id("synthesis-plan"),
      requestId: request.id,
      specificationArtifactId: specificationArtifact.id,
      steps: [
        {
          id: "synth_step_specification",
          title: "Freeze capability specification",
          description:
            "Normalize functional requirements, trust boundaries, package contract, and test obligations.",
          dependencyIds: [],
          expectedOutputs: ["specification.json"],
          requiredCapabilityIds: ["synthesis.dry-run"],
        },
        {
          id: "synth_step_workspace",
          title: "Prepare isolated workspace",
          description:
            "Create a future disposable workspace constrained to the declared filesystem and network scopes.",
          dependencyIds: ["synth_step_specification"],
          expectedOutputs: ["workspace-manifest.json"],
          requiredCapabilityIds: ["files.write"],
        },
        {
          id: "synth_step_implementation",
          title: "Implement and test package",
          description:
            "Future adapter step: invoke Codex only inside isolation, run required tests and security checks, and emit a preview package.",
          dependencyIds: ["synth_step_workspace"],
          expectedOutputs: request.outputPackageContract.expectedFiles,
          requiredCapabilityIds: ["models.invoke", "artifacts.create"],
        },
        {
          id: "synth_step_verification",
          title: "Verify before installation",
          description:
            "Run independent contract, test, security, and approval checks. Never modify the live installation directly.",
          dependencyIds: ["synth_step_implementation"],
          expectedOutputs: [
            "verification-result.json",
            "installable-package.json",
          ],
          requiredCapabilityIds: ["artifacts.create"],
        },
      ],
      riskSummary:
        "Dry-run only: no workspace, generated code, command, network call, package signature, or installation is created. Future execution requires isolation, verification, approval, atomic install, and rollback.",
      createdAt: now(),
    };
    this.assertBoundary(request);
    this.journal.record(
      request.parentGoalId,
      "model.requested",
      {
        operation: "synthesis.plan",
        requestId: request.id,
        providerId: provider.metadata.id,
      },
      {
        aggregateType: "model",
        aggregateId: provider.metadata.id,
        agentId: agent.id,
      },
    );
    const plan = await provider.structuredComplete(
      {
        operation: "synthesis.plan",
        input: `Create a safe dry-run implementation plan for: ${request.requestedCapabilityOrInterface}`,
        privacyClassification: goal.privacyPolicy.classification,
        maxOutputTokens,
        context: planCandidate,
      },
      SynthesisPlanSchema,
    );
    this.assertBoundary(request);
    this.journal.record(
      request.parentGoalId,
      "model.responded",
      {
        operation: "synthesis.plan",
        requestId: request.id,
        providerId: provider.metadata.id,
        usage: {
          inputTokens: estimatedInputTokens,
          outputTokens: Math.ceil(JSON.stringify(plan).length / 4),
          estimated: true,
        },
        estimatedCostUsd:
          (estimatedInputTokens *
            (provider.metadata.cost.inputPerMillionTokens ?? 0) +
            Math.ceil(JSON.stringify(plan).length / 4) *
              (provider.metadata.cost.outputPerMillionTokens ?? 0)) /
          1_000_000,
      },
      {
        actor: { type: "model", id: provider.metadata.id },
        aggregateType: "model",
        aggregateId: provider.metadata.id,
        agentId: agent.id,
      },
    );
    this.modelPolicy.assertAfterResponse(goal);
    this.modelPolicy.assertAgentAfterResponse(agent);
    this.assertBoundary(request);
    const workspace = SynthesisWorkspaceSchema.parse({
      id: id("synthesis-workspace"),
      requestId: request.id,
      workspaceRef: `sandbox://synthesis/${request.id}`,
      isolation: "directory",
      filesystemScope: request.allowedFilesystemScope,
      networkScope: request.allowedNetworkScope,
      baseRevision: null,
      createdAt: now(),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      destroyedAt: now(),
    });
    this.assertBoundary(request);
    const implementationArtifact = this.artifacts.create({
      goalId: request.parentGoalId,
      producingAgentId: agent.id,
      kind: "plan",
      name: "Software synthesis dry-run plan",
      description:
        "Inspectable implementation task artifact; no code was executed or installed",
      contentType: "application/json",
      content: JSON.stringify({ request, plan, workspace }, null, 2),
      sourceType: "synthesis",
      metadata: { synthesisRequestId: request.id, dryRun: true },
    });
    const result = SynthesisResultSchema.parse({
      id: id("synthesis-result"),
      requestId: request.id,
      planId: plan.id,
      workspaceId: workspace.id,
      status: "dry_run_completed",
      implementationTaskArtifactId: implementationArtifact.id,
      producedArtifactIds: [
        specificationArtifact.id,
        implementationArtifact.id,
      ],
      installablePackage: null,
      summary:
        "Dry-run implementation plan created. No generated code ran and no package was installed.",
      error: null,
      completedAt: now(),
    });
    this.assertBoundary(request);
    this.journal.record(
      request.parentGoalId,
      "synthesis.completed",
      {
        requestId: request.id,
        planId: plan.id,
        resultId: result.id,
        status: result.status,
      },
      {
        aggregateType: "synthesis",
        aggregateId: request.id,
        agentId: agent.id,
      },
    );
    return { request, plan, workspace, result };
  }
}
