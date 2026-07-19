import {
  AgentProcessSchema,
  GoalContractSchema,
  TaskGraphSchema,
  WorkspaceManifestSchema,
  type AgentProcess,
  type CapabilityGrant,
  type CreateGoalRequest,
  type GoalContract,
  type TaskGraph,
  type TaskNode,
} from "@aether-os/contracts";
import { CapabilityKernel } from "../capabilities/capabilities.js";
import {
  approvalRequiredByPolicy,
  remoteInferenceApprovalRequired,
} from "../capabilities/policy.js";
import { assertGoalTransition } from "../domain/state-machines.js";
import { KernelError } from "../errors.js";
import { EventJournal } from "../events/journal.js";
import { ContextMmu } from "../memory/context-mmu.js";
import { ModelFabric } from "../models/model-fabric.js";
import { ModelPolicyGuard } from "../models/model-policy.js";
import { validateModelResponse } from "../models/model-provider.js";
import { KernelStore } from "../persistence/store.js";
import { id, now } from "../util.js";
import { WorkspaceComposer } from "../workspace/workspace-composer.js";

export const DEMO_INTENT =
  "Design a launch plan for a privacy-first personal knowledge application, produce the product brief and implementation outline, prepare a dynamic project workspace, and request approval before any external publication.";

export interface CompilationResult {
  goal: GoalContract;
  taskGraph: TaskGraph;
  agents: AgentProcess[];
  workspace: ReturnType<WorkspaceComposer["compose"]>;
}

const defaultApprovalPolicy: GoalContract["approvalPolicy"] = {
  mode: "risk_based",
  requireApprovalFor: [
    "external_write",
    "destructive",
    "financial",
    "credential_access",
    "production_deployment",
    "privacy_sensitive_access",
  ],
  minimumRisk: "high",
  allowAgentSelfApproval: false,
  approvalTimeoutSeconds: null,
};

const defaultResourceBudget: GoalContract["resourceBudget"] = {
  maxAgents: 8,
  maxModelRequests: 24,
  maxTokens: 80_000,
  maxWallClockSeconds: 900,
  maxCostUsd: 0,
};

function mergeDefined<T extends object>(
  defaults: T,
  overrides: { [K in keyof T]?: T[K] | undefined } | undefined,
): T {
  const defined = Object.fromEntries(
    Object.entries(overrides ?? {}).filter(
      (entry): entry is [string, unknown] => entry[1] !== undefined,
    ),
  );
  return { ...defaults, ...defined };
}

function criterionFromDescription(
  description: string,
  index: number,
): GoalContract["completionCriteria"][number] {
  const normalized = description.trim();
  const lower = normalized.toLocaleLowerCase();
  const artifactIndex = lower.indexOf("artifact");
  if (artifactIndex >= 0 || lower.includes("implementation outline")) {
    const rawTarget =
      artifactIndex >= 0 ? normalized.slice(0, artifactIndex) : normalized;
    const target = rawTarget
      .replace(/^an?\s+/i, "")
      .replace(/\s+(?:must\s+)?(?:exist|exists|is present|is persisted)$/i, "")
      .trim();
    if (/[a-z0-9]/i.test(target)) {
      return {
        id: `criterion_${index + 1}`,
        description,
        kind: "artifact_exists",
        target,
        required: true,
      };
    }
  }
  if (lower.includes("approval")) {
    if (lower.includes("external publication")) {
      return {
        id: `criterion_${index + 1}`,
        description,
        kind: "approval_resolved",
        target: "external.publish",
        required: true,
      };
    }
  }
  if (lower === "deterministic goal verification passes") {
    return {
      id: `criterion_${index + 1}`,
      description,
      kind: "deterministic_check",
      target: "kernel.structural_checks",
      required: true,
    };
  }
  // The string-only create API cannot safely infer arbitrary machine evidence.
  // Required unknown criteria therefore remain manual and cannot self-certify.
  return {
    id: `criterion_${index + 1}`,
    description,
    kind: "manual",
    target: normalized,
    required: true,
  };
}

interface TaskTemplate {
  key: string;
  title: string;
  description: string;
  kind: TaskNode["kind"];
  dependencyKeys: string[];
  role: string;
  capabilities: string[];
  context: string[];
  artifactKinds: string[];
  priority: number;
}

export class GoalCompiler {
  constructor(
    private readonly store: KernelStore,
    private readonly journal: EventJournal,
    private readonly models: ModelFabric,
    private readonly modelPolicy: ModelPolicyGuard,
    private readonly capabilities: CapabilityKernel,
    private readonly memory: ContextMmu,
    private readonly workspaces: WorkspaceComposer,
    private readonly defaultMaxCostUsd = 0,
  ) {}

  create(request: CreateGoalRequest): GoalContract {
    const timestamp = now();
    const goalId = id("goal");
    const selectedProvider = this.models.get(
      request.preferredModelPolicy?.preferredProviderId ?? undefined,
    );
    const effectivePrivacyPolicy =
      request.privacyPolicy ??
      (selectedProvider.metadata.execution === "remote"
        ? {
            classification: "internal" as const,
            allowedExecution: ["remote" as const],
            allowedProviderIds: [selectedProvider.metadata.id],
            allowProviderRetention:
              selectedProvider.metadata.retention === "provider_managed" &&
              selectedProvider.metadata.retentionAuthorized,
            redactBeforeRemote: true,
          }
        : {
            classification: "confidential" as const,
            allowedExecution: ["local" as const],
            allowedProviderIds: [selectedProvider.metadata.id],
            allowProviderRetention: false,
            redactBeforeRemote: true,
          });
    const effectiveModelPolicy =
      request.preferredModelPolicy ??
      ({
        preferredProviderId: selectedProvider.metadata.id,
        preferredModelId: selectedProvider.metadata.model,
        requireLocal: selectedProvider.metadata.execution === "local",
        allowFallback: selectedProvider.metadata.execution === "local",
        requiredFeatures: [
          "structured_completion" as const,
          "streaming_completion" as const,
          "tool_completion" as const,
        ],
      } satisfies GoalContract["preferredModelPolicy"]);
    const desiredOutcomes = request.desiredOutcomes ?? [
      "A concise product brief is persisted as an artifact",
      "A practical implementation outline is persisted as an artifact",
      "A trusted-component workspace manifest is composed",
      "External publication is gated by an explicit approval decision",
      "All required deterministic verification checks pass",
    ];
    const criteria = request.completionCriteria ?? [
      "Product brief artifact exists",
      "Implementation outline artifact exists",
      "Workspace manifest artifact exists",
      "External publication approval is resolved",
      "Deterministic goal verification passes",
    ];
    const goal = GoalContractSchema.parse({
      metadata: {
        contractVersion: "1.0.0",
        labels: { compiler: "aether.goal-compiler.v1" },
      },
      id: goalId,
      userIntent: request.intent,
      desiredOutcomes: desiredOutcomes.map((description, index) => ({
        id: `outcome_${index + 1}`,
        description,
        required: true,
      })),
      constraints: (
        request.constraints ?? [
          "Keep private context local",
          "Use only explicit capability grants",
          "Do not publish externally without a user decision",
        ]
      ).map((description, index) => ({
        id: `constraint_${index + 1}`,
        category: description.toLocaleLowerCase().includes("private")
          ? "privacy"
          : "security",
        description,
        hard: true,
      })),
      completionCriteria: criteria.map(criterionFromDescription),
      approvalPolicy: request.approvalPolicy ?? defaultApprovalPolicy,
      privacyPolicy: effectivePrivacyPolicy,
      resourceBudget: mergeDefined(
        { ...defaultResourceBudget, maxCostUsd: this.defaultMaxCostUsd },
        request.resourceBudget,
      ),
      preferredModelPolicy: effectiveModelPolicy,
      status: "draft",
      createdAt: timestamp,
      updatedAt: timestamp,
      completedAt: null,
      failureReason: null,
    });
    this.store.putGoal(goal);
    this.journal.record(
      goal.id,
      "goal.created",
      { intent: goal.userIntent },
      {
        actor: { type: "user", id: "local.user" },
        aggregateType: "goal",
        aggregateId: goal.id,
      },
    );
    return goal;
  }

  async compile(goalId: string, force = false): Promise<CompilationResult> {
    const current = this.store.getGoal<GoalContract>(goalId);
    if (current.status !== "draft") {
      if (force || current.status === "compiled")
        return this.existingCompilation(current);
      throw new KernelError(
        "CONFLICT",
        `Goal '${goalId}' cannot be compiled from '${current.status}'`,
        409,
      );
    }
    const automaticApprovalRequired = [
      approvalRequiredByPolicy(current.approvalPolicy, "low", "local_read"),
      approvalRequiredByPolicy(
        current.approvalPolicy,
        "low",
        "local_write_reversible",
      ),
      approvalRequiredByPolicy(
        current.approvalPolicy,
        "medium",
        "local_write_reversible",
      ),
    ].some(Boolean);
    if (automaticApprovalRequired) {
      throw new KernelError(
        "POLICY_DENIED",
        "The goal approval policy requires a generic pre-execution approval path; automatic compilation is denied",
        403,
      );
    }
    assertGoalTransition(current.status, "compiled");
    const compiledCandidate: GoalContract = {
      ...current,
      status: "compiled",
      updatedAt: now(),
    };
    const provider = this.models.get(
      current.preferredModelPolicy.preferredProviderId ?? undefined,
    );
    if (
      provider.metadata.execution === "remote" &&
      remoteInferenceApprovalRequired(
        current.approvalPolicy,
        current.privacyPolicy.classification,
        current.privacyPolicy.redactBeforeRemote,
      )
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        "Remote model inference requires a generic pre-execution approval path under this goal policy",
        403,
      );
    }
    const redactionApplied =
      provider.metadata.execution === "remote" &&
      current.privacyPolicy.redactBeforeRemote;
    const modelInput = redactionApplied
      ? "Compile the kernel-supplied redacted goal structure. The private user intent is withheld."
      : `Compile this intent into the supplied typed goal contract: ${current.userIntent}`;
    const estimatedInputTokens = Math.ceil(modelInput.length / 4);
    this.modelPolicy.assertBeforeRequest(
      current,
      provider.metadata,
      estimatedInputTokens,
    );
    const maxOutputTokens = this.modelPolicy.outputTokenLimit(
      current,
      undefined,
      provider.metadata,
      estimatedInputTokens,
    );
    this.journal.record(goalId, "model.requested", {
      operation: "goal.compile",
      providerId: provider.metadata.id,
      modelId: provider.metadata.model,
      redactionApplied,
    });
    const modelRequest = {
      operation: "goal.compile",
      input: modelInput,
      instructions: redactionApplied
        ? "Return a bounded advisory summary. Do not infer or request withheld private data."
        : "Preserve policy and budgets. Return a GoalContract.",
      privacyClassification: current.privacyPolicy.classification,
      context: redactionApplied
        ? {
            id: compiledCandidate.id,
            desiredOutcomeCount: compiledCandidate.desiredOutcomes.length,
            constraintCategories: compiledCandidate.constraints.map(
              ({ category }) => category,
            ),
            classification: compiledCandidate.privacyPolicy.classification,
          }
        : compiledCandidate,
      maxOutputTokens,
    };
    let modelProposal: GoalContract = compiledCandidate;
    let responseUsage = {
      inputTokens: estimatedInputTokens,
      outputTokens: 0,
      estimated: true,
    };
    if (redactionApplied) {
      const advisory = validateModelResponse(
        await provider.complete(modelRequest),
        provider.metadata,
      );
      if (advisory.finishReason !== "completed") {
        throw new KernelError(
          "MODEL_PROVIDER_ERROR",
          `Goal compilation response ended with '${advisory.finishReason}'`,
          502,
        );
      }
      responseUsage = { ...advisory.usage, estimated: false };
    } else {
      modelProposal = await provider.structuredComplete(
        modelRequest,
        GoalContractSchema,
      );
      responseUsage = {
        inputTokens: estimatedInputTokens,
        outputTokens: Math.ceil(JSON.stringify(modelProposal).length / 4),
        estimated: true,
      };
    }
    // Model output is advisory data, never kernel authority. Identity, intent,
    // policies, budgets, status, and timestamps are restored from trusted state.
    const compiledGoal = GoalContractSchema.parse({
      ...modelProposal,
      metadata: compiledCandidate.metadata,
      id: compiledCandidate.id,
      userIntent: compiledCandidate.userIntent,
      desiredOutcomes: compiledCandidate.desiredOutcomes,
      constraints: compiledCandidate.constraints,
      completionCriteria: compiledCandidate.completionCriteria,
      approvalPolicy: compiledCandidate.approvalPolicy,
      privacyPolicy: compiledCandidate.privacyPolicy,
      resourceBudget: compiledCandidate.resourceBudget,
      preferredModelPolicy: compiledCandidate.preferredModelPolicy,
      status: "compiled",
      createdAt: compiledCandidate.createdAt,
      updatedAt: compiledCandidate.updatedAt,
      completedAt: null,
      failureReason: null,
    });
    this.journal.record(
      goalId,
      "model.responded",
      {
        operation: "goal.compile",
        providerId: provider.metadata.id,
        modelId: provider.metadata.model,
        advisoryOnly: true,
        usage: responseUsage,
        estimatedCostUsd:
          (responseUsage.inputTokens *
            (provider.metadata.cost.inputPerMillionTokens ?? 0) +
            responseUsage.outputTokens *
              (provider.metadata.cost.outputPerMillionTokens ?? 0)) /
          1_000_000,
      },
      { actor: { type: "model", id: provider.metadata.id } },
    );
    this.modelPolicy.assertAfterResponse(current);
    const postModelGoal = this.store.getGoal<GoalContract>(goalId);
    if (
      postModelGoal.status !== "draft" ||
      postModelGoal.updatedAt !== current.updatedAt
    ) {
      throw new KernelError(
        "CONFLICT",
        `Goal '${goalId}' changed while compilation was in flight`,
        409,
        {
          expectedStatus: "draft",
          actualStatus: postModelGoal.status,
        },
      );
    }

    const result = this.store.transaction(() => {
      const persisted = this.store.getGoal<GoalContract>(goalId);
      if (
        persisted.status !== "draft" ||
        persisted.updatedAt !== current.updatedAt
      ) {
        throw new KernelError(
          "CONFLICT",
          `Goal '${goalId}' changed before compilation commit`,
          409,
        );
      }
      this.store.putGoal(compiledGoal);
      this.journal.record(goalId, "goal.compiled", {
        status: compiledGoal.status,
      });
      const contextAddresses = {
        goal: `ctx://goals/${goalId}/contract`,
        privacy: `ctx://system/${goalId}/privacy-principles`,
        preference: `ctx://preferences/${goalId}/privacy`,
      };
      const providerUse =
        provider.metadata.execution === "remote"
          ? compiledGoal.privacyPolicy.redactBeforeRemote
            ? "redacted_remote"
            : "remote_allowed"
          : "local_only";
      const goalPage = this.memory.createPage({
        address: contextAddresses.goal,
        type: "working",
        summary:
          "Typed goal contract, desired outcomes, constraints, policies, and completion criteria",
        content: JSON.stringify(compiledGoal, null, 2),
        goalId,
        createdBy: "aether.goal-compiler",
        privacyClassification: compiledGoal.privacyPolicy.classification,
        importance: 1,
        providerUse,
      });
      const privacyPage = this.memory.createPage({
        address: contextAddresses.privacy,
        type: "procedural",
        summary:
          "Privacy-first product and launch principles; full detail is loaded on demand",
        content:
          "Prefer local-first storage, explicit consent, data minimization, transparent permissions, export and deletion, auditable remote inference, and evidence-backed trust claims.",
        goalId,
        createdBy: "aether.system",
        sourceType: "system",
        sourceId: "aether.system",
        privacyClassification: "internal",
        importance: 0.9,
        providerUse,
      });
      const preferencePage = this.memory.createPage({
        address: contextAddresses.preference,
        type: "preference",
        summary:
          "The user prefers privacy-first choices and approval before publication",
        content:
          "Keep user knowledge private by default. Never externally publish without an explicit, independent user decision.",
        goalId,
        createdBy: "local.user",
        sourceType: "user",
        sourceId: "local.user",
        privacyClassification: "confidential",
        importance: 1,
        providerUse,
      });

      const templates: TaskTemplate[] = [
        {
          key: "coordinate",
          title: "Coordinate launch-plan execution",
          description:
            "Establish the execution frame, create scoped child agents, and checkpoint the goal plan.",
          kind: "planning",
          dependencyKeys: [],
          role: "Goal coordinator",
          capabilities: [
            "agents.spawn",
            "memory.read",
            "models.invoke",
            "artifacts.create",
            "synthesis.dry-run",
          ],
          context: [goalPage.address],
          artifactKinds: ["plan"],
          priority: 100,
        },
        {
          key: "research",
          title: "Research privacy-first launch principles",
          description:
            "Resolve the procedural privacy page via a semantic page fault and synthesize launch principles.",
          kind: "research",
          dependencyKeys: ["coordinate"],
          role: "Privacy researcher",
          capabilities: ["memory.read", "models.invoke", "artifacts.create"],
          context: [goalPage.address],
          artifactKinds: ["report"],
          priority: 90,
        },
        {
          key: "brief",
          title: "Produce product brief",
          description:
            "Create an audience, positioning, promise, launch outcome, and measurable success brief.",
          kind: "synthesis",
          dependencyKeys: ["research"],
          role: "Product strategist",
          capabilities: ["memory.read", "models.invoke", "artifacts.create"],
          context: [goalPage.address, preferencePage.address],
          artifactKinds: ["document"],
          priority: 80,
        },
        {
          key: "implementation",
          title: "Produce implementation outline",
          description:
            "Translate privacy principles into a practical product and launch implementation sequence.",
          kind: "synthesis",
          dependencyKeys: ["research"],
          role: "Technical architect",
          capabilities: ["memory.read", "models.invoke", "artifacts.create"],
          context: [goalPage.address, privacyPage.address],
          artifactKinds: ["specification"],
          priority: 80,
        },
        {
          key: "workspace",
          title: "Compose dynamic project workspace",
          description:
            "Compose a trusted-component manifest bound to live goal resources.",
          kind: "synthesis",
          dependencyKeys: ["brief", "implementation"],
          role: "Interface composer",
          capabilities: [
            "memory.read",
            "models.invoke",
            "ui.compose",
            "artifacts.create",
          ],
          context: [goalPage.address],
          artifactKinds: ["workspace_manifest"],
          priority: 70,
        },
        {
          key: "publication",
          title: "Gate external publication",
          description:
            "Prepare a dry-run publication proposal and pause for an independent approval decision.",
          kind: "approval",
          dependencyKeys: ["workspace"],
          role: "Publication steward",
          capabilities: [
            "memory.read",
            "models.invoke",
            "external.publish",
            "artifacts.create",
          ],
          context: [goalPage.address, preferencePage.address],
          artifactKinds: ["agent_output"],
          priority: 60,
        },
      ];
      if (templates.length > compiledGoal.resourceBudget.maxAgents) {
        throw new KernelError(
          "BUDGET_EXCEEDED",
          "Compiled graph exceeds the goal agent budget",
          409,
        );
      }
      const taskIds = Object.fromEntries(
        templates.map(({ key }) => [key, id("task")]),
      ) as Record<string, string>;
      const agentIds = Object.fromEntries(
        templates.map(({ key }) => [key, id("agent")]),
      ) as Record<string, string>;
      const coordinatorAgentId = agentIds.coordinate as string;
      const timestamp = now();
      const tasks: TaskNode[] = templates.map((template) => {
        const taskId = taskIds[template.key] as string;
        return {
          id: taskId,
          goalId,
          parentTaskId:
            template.key === "coordinate"
              ? null
              : (taskIds.coordinate as string),
          title: template.title,
          description: template.description,
          kind: template.kind,
          dependencyIds: template.dependencyKeys.map(
            (key) => taskIds[key] as string,
          ),
          assignedAgentId: agentIds[template.key] as string,
          requiredContext: template.context,
          requiredCapabilities: template.capabilities,
          outputContract: {
            description: `${template.title} must produce a persisted, provenance-bearing output`,
            artifactKinds: template.artifactKinds,
            schema:
              template.key === "workspace"
                ? {
                    type: "object",
                    required: [
                      "id",
                      "goalId",
                      "components",
                      "actions",
                      "layout",
                    ],
                  }
                : { type: "string", minLength: 24 },
          },
          verificationContract: {
            requirements: [
              {
                id: `verify_${template.key}_artifact`,
                description: "Declared output artifacts exist with provenance",
                kind: "artifact",
                required: true,
              },
              {
                id: `verify_${template.key}_permission`,
                description: "All task capabilities have explicit grants",
                kind: "permission",
                required: true,
              },
            ],
            independentVerifierRequired: template.key === "publication",
          },
          state: "pending",
          priority: template.priority,
          attempt: 0,
          maxAttempts: 2,
          blockedReason:
            template.dependencyKeys.length > 0
              ? "Waiting for dependencies"
              : null,
          createdAt: timestamp,
          updatedAt: timestamp,
          startedAt: null,
          completedAt: null,
        };
      });
      tasks.forEach((task, index) => {
        this.store.putTask(task, index);
        this.journal.record(
          goalId,
          "task.created",
          {
            taskId: task.id,
            title: task.title,
            dependencyIds: task.dependencyIds,
          },
          {
            aggregateType: "task",
            aggregateId: task.id,
            taskId: task.id,
          },
        );
      });

      const agents: AgentProcess[] = [];
      for (const template of templates) {
        const task = tasks.find(
          ({ id: taskId }) => taskId === taskIds[template.key],
        ) as TaskNode;
        const agentId = agentIds[template.key] as string;
        let agent = AgentProcessSchema.parse({
          id: agentId,
          parentGoalId: goalId,
          parentAgentId:
            template.key === "coordinate" ? null : coordinatorAgentId,
          role: template.role,
          objective: template.description,
          assignedTaskId: task.id,
          modelProfile: {
            providerId: provider.metadata.id,
            modelId: provider.metadata.model,
            execution: provider.metadata.execution,
            features: [
              "structured_completion",
              "streaming_completion",
              "tool_completion",
            ],
            structuredOutputSchema: null,
          },
          contextAllocation: {
            pageReferences: [],
            maxPages: 16,
            maxTokens: 16_000,
            allocatedAt: timestamp,
          },
          capabilityGrants: [],
          resourceBudget: {
            maxAgents: template.key === "coordinate" ? templates.length - 1 : 1,
            maxModelRequests: 4,
            maxTokens: 12_000,
            maxWallClockSeconds: 300,
            maxCostUsd: compiledGoal.resourceBudget.maxCostUsd,
          },
          state: "created",
          checkpoint: null,
          outputContract: task.outputContract,
          verificationContract: task.verificationContract,
          createdAt: timestamp,
          updatedAt: timestamp,
          startedAt: null,
          completedAt: null,
          failureReason: null,
        });
        this.store.putAgent(agent);
        const grants: CapabilityGrant[] = template.capabilities.map(
          (capabilityId) =>
            this.capabilities.grant(goalId, agentId, capabilityId, {
              goalId,
              taskId: task.id,
            }),
        );
        for (const address of template.context) {
          const page =
            this.store.getContextPage<Parameters<ContextMmu["allocate"]>[1]>(
              address,
            );
          if (page)
            this.memory.allocate(agentId, page, address === goalPage.address);
        }
        agent = AgentProcessSchema.parse({
          ...agent,
          capabilityGrants: grants,
          contextAllocation: this.memory.allocationFor(agentId),
          updatedAt: now(),
        });
        this.store.putAgent(agent);
        agents.push(agent);
        this.journal.record(
          goalId,
          "agent.created",
          {
            agentId,
            parentAgentId: agent.parentAgentId,
            taskId: task.id,
            role: agent.role,
          },
          {
            aggregateType: "agent",
            aggregateId: agentId,
            agentId,
            taskId: task.id,
          },
        );
      }
      const graph = TaskGraphSchema.parse({
        goalId,
        nodes: tasks,
        edges: tasks.flatMap((task) => [
          ...task.dependencyIds.map((dependencyId) => ({
            fromTaskId: task.id,
            toTaskId: dependencyId,
            type: "depends_on" as const,
          })),
          ...(task.parentTaskId
            ? [
                {
                  fromTaskId: task.parentTaskId,
                  toTaskId: task.id,
                  type: "parent_of" as const,
                },
              ]
            : []),
        ]),
        version: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      const workspace = WorkspaceManifestSchema.parse(
        this.workspaces.compose(compiledGoal),
      );
      return { goal: compiledGoal, taskGraph: graph, agents, workspace };
    });
    return result;
  }

  private existingCompilation(goal: GoalContract): CompilationResult {
    const tasks = this.store.listTasks<TaskNode>(goal.id);
    const agents = this.store.listAgents<AgentProcess>(goal.id);
    const workspace = this.store.getWorkspaceByGoal<
      ReturnType<WorkspaceComposer["compose"]>
    >(goal.id);
    if (!workspace || tasks.length === 0 || agents.length === 0) {
      throw new KernelError(
        "CONFLICT",
        `Goal '${goal.id}' has no complete persisted compilation`,
        409,
      );
    }
    const createdAt = tasks[0]?.createdAt ?? goal.updatedAt;
    return {
      goal,
      taskGraph: TaskGraphSchema.parse({
        goalId: goal.id,
        nodes: tasks,
        edges: tasks.flatMap((task) => [
          ...task.dependencyIds.map((dependencyId) => ({
            fromTaskId: task.id,
            toTaskId: dependencyId,
            type: "depends_on" as const,
          })),
          ...(task.parentTaskId
            ? [
                {
                  fromTaskId: task.parentTaskId,
                  toTaskId: task.id,
                  type: "parent_of" as const,
                },
              ]
            : []),
        ]),
        version: 1,
        createdAt,
        updatedAt: goal.updatedAt,
      }),
      agents,
      workspace,
    };
  }
}
