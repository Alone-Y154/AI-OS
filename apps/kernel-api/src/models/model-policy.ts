import type {
  AgentProcess,
  GoalContract,
  JournalEvent,
  PrivacyClassification,
} from "@aether-os/contracts";
import { KernelError } from "../errors.js";
import { EventJournal } from "../events/journal.js";
import type { ModelProviderMetadata } from "./model-provider.js";

function numericUsage(
  event: JournalEvent,
  key: "inputTokens" | "outputTokens",
): number {
  const usage = event.payload.usage;
  if (!usage || typeof usage !== "object" || Array.isArray(usage)) return 0;
  const value = usage[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function eventCost(event: JournalEvent): number {
  const value = event.payload.estimatedCostUsd;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function providerFeatures(metadata: ModelProviderMetadata): Set<string> {
  return new Set([
    ...(metadata.capabilities.structuredCompletion
      ? ["structured_completion"]
      : []),
    ...(metadata.capabilities.streaming ? ["streaming_completion"] : []),
    ...(metadata.capabilities.tools ? ["tool_completion"] : []),
  ]);
}

export class ModelPolicyGuard {
  constructor(private readonly journal: EventJournal) {}

  assertClassificationAllowed(
    provider: ModelProviderMetadata,
    classification: PrivacyClassification,
    details: Record<string, unknown> = {},
  ): void {
    const rank = {
      public: 0,
      internal: 1,
      confidential: 2,
      restricted: 3,
    } as const;
    if (rank[provider.privacy] < rank[classification]) {
      throw new KernelError(
        "POLICY_DENIED",
        `Provider '${provider.id}' is cleared for '${provider.privacy}' data, not '${classification}' data`,
        403,
        {
          providerId: provider.id,
          providerPrivacy: provider.privacy,
          classification,
          ...details,
        },
      );
    }
  }

  assertProviderAllowed(
    goal: GoalContract,
    provider: ModelProviderMetadata,
  ): void {
    if (!provider.configured) {
      throw new KernelError(
        "MODEL_PROVIDER_ERROR",
        `Provider '${provider.id}' is not configured`,
        503,
      );
    }
    if (!goal.privacyPolicy.allowedExecution.includes(provider.execution)) {
      throw new KernelError(
        "POLICY_DENIED",
        `Goal privacy policy disallows ${provider.execution} model execution`,
        403,
      );
    }
    this.assertClassificationAllowed(
      provider,
      goal.privacyPolicy.classification,
    );
    if (
      goal.preferredModelPolicy.requireLocal &&
      provider.execution !== "local"
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        "Goal model policy requires local execution",
        403,
      );
    }
    if (!goal.privacyPolicy.allowedProviderIds.includes(provider.id)) {
      throw new KernelError(
        "POLICY_DENIED",
        `Provider '${provider.id}' is outside the goal allow-list`,
        403,
        {
          providerId: provider.id,
          allowedProviderIds: goal.privacyPolicy.allowedProviderIds,
        },
      );
    }
    if (
      provider.retention === "provider_managed" &&
      !provider.retentionAuthorized
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        `Provider '${provider.id}' may retain data and operator retention consent is not configured`,
        403,
      );
    }
    if (
      provider.retention === "provider_managed" &&
      !goal.privacyPolicy.allowProviderRetention
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        "Goal privacy policy disallows provider-managed retention",
        403,
        {
          providerId: provider.id,
        },
      );
    }
    if (
      goal.preferredModelPolicy.preferredModelId &&
      !goal.preferredModelPolicy.allowFallback &&
      provider.model !== goal.preferredModelPolicy.preferredModelId
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        `Model '${provider.model}' is not the required preferred model`,
        403,
      );
    }
    const features = providerFeatures(provider);
    const missingFeatures = goal.preferredModelPolicy.requiredFeatures.filter(
      (feature) => !features.has(feature),
    );
    if (missingFeatures.length > 0) {
      throw new KernelError(
        "POLICY_DENIED",
        "Assigned model lacks required features",
        403,
        { missingFeatures },
      );
    }
  }

  assertBeforeRequest(
    goal: GoalContract,
    provider: ModelProviderMetadata,
    estimatedInputTokens = 0,
  ): void {
    this.assertProviderAllowed(goal, provider);
    const elapsedSeconds = (Date.now() - Date.parse(goal.createdAt)) / 1_000;
    if (elapsedSeconds > goal.resourceBudget.maxWallClockSeconds) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        "Goal wall-clock budget has expired",
        409,
        {
          elapsedSeconds,
          maxWallClockSeconds: goal.resourceBudget.maxWallClockSeconds,
        },
      );
    }
    const events = this.journal.listAll(goal.id);
    const requestCount = events.filter(
      ({ type }) => type === "model.requested",
    ).length;
    if (requestCount >= goal.resourceBudget.maxModelRequests) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        "Goal model-request budget is exhausted",
        409,
        {
          requestCount,
          maxModelRequests: goal.resourceBudget.maxModelRequests,
        },
      );
    }
    const responses = events.filter(({ type }) => type === "model.responded");
    const usedTokens = responses.reduce(
      (total, event) =>
        total +
        numericUsage(event, "inputTokens") +
        numericUsage(event, "outputTokens"),
      0,
    );
    if (usedTokens + estimatedInputTokens > goal.resourceBudget.maxTokens) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        "Goal token budget would be exceeded",
        409,
        {
          usedTokens,
          estimatedInputTokens,
          maxTokens: goal.resourceBudget.maxTokens,
        },
      );
    }
    if (
      provider.execution === "remote" &&
      (provider.cost.inputPerMillionTokens === null ||
        provider.cost.outputPerMillionTokens === null)
    ) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        "Remote provider cost metadata is required before budgeted execution",
        409,
      );
    }
    const spentUsd = responses.reduce(
      (total, event) => total + eventCost(event),
      0,
    );
    const estimatedRequestCost =
      (estimatedInputTokens * (provider.cost.inputPerMillionTokens ?? 0)) /
      1_000_000;
    const hasNonzeroCost =
      (provider.cost.inputPerMillionTokens ?? 0) > 0 ||
      (provider.cost.outputPerMillionTokens ?? 0) > 0;
    if (
      hasNonzeroCost &&
      spentUsd + estimatedRequestCost > goal.resourceBudget.maxCostUsd &&
      provider.execution === "remote"
    ) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        "Goal model cost budget is exhausted",
        409,
        {
          spentUsd,
          estimatedRequestCost,
          maxCostUsd: goal.resourceBudget.maxCostUsd,
        },
      );
    }
  }

  assertAfterResponse(goal: GoalContract): void {
    const responses = this.journal
      .listAll(goal.id)
      .filter(({ type }) => type === "model.responded");
    const usedTokens = responses.reduce(
      (total, event) =>
        total +
        numericUsage(event, "inputTokens") +
        numericUsage(event, "outputTokens"),
      0,
    );
    if (usedTokens > goal.resourceBudget.maxTokens) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        "Model response exceeded the goal token budget",
        409,
        {
          usedTokens,
          maxTokens: goal.resourceBudget.maxTokens,
        },
      );
    }
    const spentUsd = responses.reduce(
      (total, event) => total + eventCost(event),
      0,
    );
    if (spentUsd > goal.resourceBudget.maxCostUsd) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        "Model response exceeded the goal cost budget",
        409,
        {
          spentUsd,
          maxCostUsd: goal.resourceBudget.maxCostUsd,
        },
      );
    }
  }

  assertAgentBeforeRequest(
    agent: AgentProcess,
    provider: ModelProviderMetadata,
    estimatedInputTokens = 0,
  ): void {
    const elapsedSeconds = (Date.now() - Date.parse(agent.createdAt)) / 1_000;
    if (elapsedSeconds > agent.resourceBudget.maxWallClockSeconds) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        `Agent '${agent.id}' wall-clock budget has expired`,
        409,
        {
          elapsedSeconds,
          maxWallClockSeconds: agent.resourceBudget.maxWallClockSeconds,
        },
      );
    }
    const events = this.journal.listAll(agent.parentGoalId);
    const requestCount = events.filter(
      ({ type, agentId }) => type === "model.requested" && agentId === agent.id,
    ).length;
    if (requestCount >= agent.resourceBudget.maxModelRequests) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        `Agent '${agent.id}' model-request budget is exhausted`,
        409,
        {
          requestCount,
          maxModelRequests: agent.resourceBudget.maxModelRequests,
        },
      );
    }
    const responses = events.filter(
      ({ type, agentId }) => type === "model.responded" && agentId === agent.id,
    );
    const usedTokens = responses.reduce(
      (total, event) =>
        total +
        numericUsage(event, "inputTokens") +
        numericUsage(event, "outputTokens"),
      0,
    );
    if (usedTokens + estimatedInputTokens > agent.resourceBudget.maxTokens) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        `Agent '${agent.id}' token budget would be exceeded`,
        409,
        {
          usedTokens,
          estimatedInputTokens,
          maxTokens: agent.resourceBudget.maxTokens,
        },
      );
    }
    const spentUsd = responses.reduce(
      (total, event) => total + eventCost(event),
      0,
    );
    const estimatedRequestCost =
      (estimatedInputTokens * (provider.cost.inputPerMillionTokens ?? 0)) /
      1_000_000;
    if (spentUsd + estimatedRequestCost > agent.resourceBudget.maxCostUsd) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        `Agent '${agent.id}' model cost budget would be exceeded`,
        409,
        {
          spentUsd,
          estimatedRequestCost,
          maxCostUsd: agent.resourceBudget.maxCostUsd,
        },
      );
    }
  }

  assertAgentAfterResponse(agent: AgentProcess): void {
    const responses = this.journal
      .listAll(agent.parentGoalId)
      .filter(
        ({ type, agentId }) =>
          type === "model.responded" && agentId === agent.id,
      );
    const usedTokens = responses.reduce(
      (total, event) =>
        total +
        numericUsage(event, "inputTokens") +
        numericUsage(event, "outputTokens"),
      0,
    );
    if (usedTokens > agent.resourceBudget.maxTokens) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        `Agent '${agent.id}' response exceeded its token budget`,
        409,
        {
          usedTokens,
          maxTokens: agent.resourceBudget.maxTokens,
        },
      );
    }
    const spentUsd = responses.reduce(
      (total, event) => total + eventCost(event),
      0,
    );
    if (spentUsd > agent.resourceBudget.maxCostUsd) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        `Agent '${agent.id}' response exceeded its cost budget`,
        409,
        {
          spentUsd,
          maxCostUsd: agent.resourceBudget.maxCostUsd,
        },
      );
    }
  }

  outputTokenLimit(
    goal: GoalContract,
    agent: AgentProcess | undefined,
    provider: ModelProviderMetadata,
    estimatedInputTokens: number,
    hardCap = 4_096,
  ): number {
    const events = this.journal.listAll(goal.id);
    const goalResponses = events.filter(
      ({ type }) => type === "model.responded",
    );
    const goalUsedTokens = goalResponses.reduce(
      (total, event) =>
        total +
        numericUsage(event, "inputTokens") +
        numericUsage(event, "outputTokens"),
      0,
    );
    const limits = [
      hardCap,
      goal.resourceBudget.maxTokens - goalUsedTokens - estimatedInputTokens,
    ];
    const inputCost =
      (estimatedInputTokens * (provider.cost.inputPerMillionTokens ?? 0)) /
      1_000_000;
    const outputRate = provider.cost.outputPerMillionTokens;
    if (outputRate !== null && outputRate > 0) {
      const remainingGoalCost =
        goal.resourceBudget.maxCostUsd -
        goalResponses.reduce((total, event) => total + eventCost(event), 0) -
        inputCost;
      limits.push(Math.floor((remainingGoalCost * 1_000_000) / outputRate));
    }
    if (agent) {
      const agentResponses = events.filter(
        ({ type, agentId }) =>
          type === "model.responded" && agentId === agent.id,
      );
      const agentUsedTokens = agentResponses.reduce(
        (total, event) =>
          total +
          numericUsage(event, "inputTokens") +
          numericUsage(event, "outputTokens"),
        0,
      );
      limits.push(
        agent.resourceBudget.maxTokens - agentUsedTokens - estimatedInputTokens,
      );
      if (outputRate !== null && outputRate > 0) {
        const remainingAgentCost =
          agent.resourceBudget.maxCostUsd -
          agentResponses.reduce((total, event) => total + eventCost(event), 0) -
          inputCost;
        limits.push(Math.floor((remainingAgentCost * 1_000_000) / outputRate));
      }
    }
    const limit = Math.floor(Math.min(...limits));
    if (limit < 1) {
      throw new KernelError(
        "BUDGET_EXCEEDED",
        "No output-token budget remains for this model request",
        409,
        {
          limits,
        },
      );
    }
    return limit;
  }
}
