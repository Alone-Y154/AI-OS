import {
  ALPHA_IPC_MAX_PACKET_BYTES,
  ALPHA_IPC_MAX_IN_FLIGHT,
  ALPHA_IPC_PROTOCOL,
  ALPHA_IPC_REQUESTS_PER_MINUTE,
  ALPHA_IPC_VERSION,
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
  AlphaHelloResultSchema,
  AlphaIpcFailureResponseSchema,
  AlphaIpcMethodValues,
  AlphaIpcRequestSchema,
  AlphaIpcSuccessResponseSchema,
  AlphaMemoryGetResultSchema,
  AlphaMemoryListResultSchema,
  AlphaModelListResultSchema,
  AlphaSystemHealthResultSchema,
  AlphaTaskListResultSchema,
  AlphaWorkspaceGetResultSchema,
  GoalContractSchema,
  IdSchema,
  type AlphaIpcErrorCode,
  type AlphaIpcFailureResponse,
  type AlphaIpcRequest,
  type AlphaIpcResponse,
  type GoalContract,
  type ModelDescriptor,
} from "@aether-os/contracts";
import type { z } from "zod";
import type { ApprovalRequestRecord } from "../capabilities/policy.js";
import { KernelError } from "../errors.js";
import { DEMO_INTENT } from "../goals/goal-compiler.js";
import type { AetherRuntime } from "../runtime.js";

export const ALPHA_SERVER_VERSION = "0.1.0-alpha.1" as const;
const ALPHA_GOAL_LABEL = "phase1-non-authoritative" as const;
const ALPHA_RESULT_BUDGET_BYTES = 56 * 1_024;
const RESPONSE_CACHE_LIMIT = 256;

const alphaCapabilityIds = new Set([
  "agents.spawn",
  "memory.read",
  "models.invoke",
  "artifacts.create",
  "ui.compose",
  "synthesis.dry-run",
  "external.publish",
]);

export interface AlphaDispatchOutcome {
  response: AlphaIpcResponse;
  close: boolean;
}

interface CachedResponse {
  fingerprint: string;
  response: AlphaIpcResponse;
}

interface PendingResponse {
  fingerprint: string;
  promise: Promise<AlphaIpcResponse>;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function jsonDetails(value: unknown): Record<string, unknown> {
  try {
    const serialized = JSON.stringify(value);
    const parsed = serialized === undefined ? {} : JSON.parse(serialized);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : { value: parsed };
  } catch {
    return {};
  }
}

function requestIdFrom(value: unknown): string {
  if (!value || typeof value !== "object") return "request_invalid";
  const candidate = (value as Record<string, unknown>).requestId;
  return IdSchema.safeParse(candidate).success
    ? (candidate as string)
    : "request_invalid";
}

function failure(
  requestId: string,
  code: AlphaIpcErrorCode,
  message: string,
  details: Record<string, unknown> = {},
): AlphaIpcFailureResponse {
  return AlphaIpcFailureResponseSchema.parse({
    protocol: ALPHA_IPC_PROTOCOL,
    version: ALPHA_IPC_VERSION,
    requestId,
    ok: false,
    error: { code, message, details },
  });
}

function kernelFailure(requestId: string, error: unknown): AlphaIpcResponse {
  if (!(error instanceof KernelError)) {
    return failure(
      requestId,
      "internal_error",
      "The alpha runtime could not complete the request",
    );
  }
  const code: AlphaIpcErrorCode =
    error.code === "NOT_FOUND"
      ? "not_found"
      : error.code === "CONFLICT" || error.code === "INVALID_STATE_TRANSITION"
        ? "conflict"
        : error.code === "VALIDATION_ERROR"
          ? "invalid_request"
          : error.code === "POLICY_DENIED" || error.code === "APPROVAL_REQUIRED"
            ? "alpha_non_authoritative"
            : "internal_error";
  return failure(requestId, code, error.message, jsonDetails(error.details));
}

function success(
  requestId: string,
  resultSchema: z.ZodType,
  result: unknown,
): AlphaIpcResponse {
  const validatedResult = resultSchema.parse(result);
  const response = AlphaIpcSuccessResponseSchema.parse({
    protocol: ALPHA_IPC_PROTOCOL,
    version: ALPHA_IPC_VERSION,
    requestId,
    ok: true,
    result: validatedResult,
  });
  if (
    Buffer.byteLength(JSON.stringify(response), "utf8") >
    ALPHA_IPC_MAX_PACKET_BYTES
  ) {
    return failure(
      requestId,
      "quota_exceeded",
      "The requested projection exceeds the Phase 1 packet budget",
      { maxPacketBytes: ALPHA_IPC_MAX_PACKET_BYTES },
    );
  }
  return response;
}

function isAlphaGoal(goal: GoalContract): boolean {
  const allowedExecution = goal.privacyPolicy.allowedExecution;
  const allowedProviders = goal.privacyPolicy.allowedProviderIds;
  return (
    goal.metadata.labels["aether.alpha.mode"] === ALPHA_GOAL_LABEL &&
    goal.preferredModelPolicy.preferredProviderId === "deterministic.default" &&
    goal.preferredModelPolicy.preferredModelId === "aether-deterministic-v1" &&
    goal.preferredModelPolicy.requireLocal === true &&
    allowedExecution.length === 1 &&
    allowedExecution[0] === "local" &&
    allowedProviders.length === 1 &&
    allowedProviders[0] === "deterministic.default"
  );
}

export class AlphaIpcDispatcher {
  readonly startedAt = Date.now();
  private windowStartedAt = Date.now();
  private requestsInWindow = 0;
  private readonly cache = new Map<string, CachedResponse>();
  private readonly pending = new Map<string, PendingResponse>();

  constructor(readonly runtime: AetherRuntime) {}

  createSession(): AlphaIpcSession {
    return new AlphaIpcSession(this);
  }

  admit(requestId: string): AlphaIpcResponse | null {
    if (Date.now() - this.windowStartedAt >= 60_000) {
      this.windowStartedAt = Date.now();
      this.requestsInWindow = 0;
    }
    this.requestsInWindow += 1;
    return this.requestsInWindow > ALPHA_IPC_REQUESTS_PER_MINUTE
      ? failure(
          requestId,
          "quota_exceeded",
          "The alpha IPC process exceeded its request rate",
          { requestsPerMinute: ALPHA_IPC_REQUESTS_PER_MINUTE },
        )
      : null;
  }

  async dispatchValidated(
    request: AlphaIpcRequest,
    fingerprint: string,
  ): Promise<AlphaDispatchOutcome> {
    const cached = this.cache.get(request.requestId);
    if (cached) {
      return cached.fingerprint === fingerprint
        ? { response: cached.response, close: false }
        : {
            response: failure(
              request.requestId,
              "conflict",
              "A request ID cannot be reused for different content",
            ),
            close: true,
          };
    }
    const pending = this.pending.get(request.requestId);
    if (pending) {
      return pending.fingerprint === fingerprint
        ? { response: await pending.promise, close: false }
        : {
            response: failure(
              request.requestId,
              "conflict",
              "An in-flight request ID cannot be reused for different content",
            ),
            close: true,
          };
    }
    if (this.pending.size >= ALPHA_IPC_MAX_IN_FLIGHT) {
      return {
        response: failure(
          request.requestId,
          "quota_exceeded",
          "The alpha IPC process exceeded its in-flight request limit",
          { maxInFlight: ALPHA_IPC_MAX_IN_FLIGHT },
        ),
        close: false,
      };
    }

    const promise = this.execute(request);
    this.pending.set(request.requestId, { fingerprint, promise });
    const response = await promise.finally(() =>
      this.pending.delete(request.requestId),
    );
    this.cache.set(request.requestId, { fingerprint, response });
    if (this.cache.size > RESPONSE_CACHE_LIMIT) {
      const oldest = this.cache.keys().next().value;
      if (oldest) this.cache.delete(oldest);
    }
    return { response, close: false };
  }

  private alphaGoal(goalId: string): GoalContract {
    const goal = GoalContractSchema.parse(
      this.runtime.store.getGoal<GoalContract>(goalId),
    );
    if (!isAlphaGoal(goal)) {
      throw new KernelError(
        "POLICY_DENIED",
        "Phase 1 IPC accepts only alpha-labelled deterministic local goals",
        403,
        { goalId },
      );
    }
    return goal;
  }

  private createAlphaGoal(intent: string): GoalContract {
    const created = this.runtime.compiler.create({
      intent,
      privacyPolicy: {
        classification: "confidential",
        allowedExecution: ["local"],
        allowedProviderIds: ["deterministic.default"],
        allowProviderRetention: false,
        redactBeforeRemote: true,
      },
      preferredModelPolicy: {
        preferredProviderId: "deterministic.default",
        preferredModelId: "aether-deterministic-v1",
        requireLocal: true,
        allowFallback: false,
        requiredFeatures: [
          "structured_completion",
          "streaming_completion",
          "tool_completion",
        ],
      },
      resourceBudget: { maxCostUsd: 0 },
    });
    const labelled = GoalContractSchema.parse({
      ...created,
      metadata: {
        ...created.metadata,
        labels: {
          ...created.metadata.labels,
          "aether.alpha.mode": ALPHA_GOAL_LABEL,
          "aether.alpha.authority": "none",
          "aether.alpha.effects": "disabled",
        },
      },
    });
    this.runtime.store.putGoal(labelled);
    return labelled;
  }

  private assertCompiledAlphaBoundary(goalId: string): void {
    this.alphaGoal(goalId);
    const agents = this.runtime.goalDetail(goalId).agents;
    if (
      agents.some(
        ({ modelProfile }) =>
          modelProfile.providerId !== "deterministic.default" ||
          modelProfile.modelId !== "aether-deterministic-v1" ||
          modelProfile.execution !== "local",
      )
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        "Phase 1 refuses any compiled graph with a non-deterministic model provider",
        403,
        { goalId },
      );
    }
    for (const agent of agents) {
      for (const grant of agent.capabilityGrants) {
        if (!alphaCapabilityIds.has(grant.capabilityId)) {
          throw new KernelError(
            "POLICY_DENIED",
            `Capability '${grant.capabilityId}' is outside the Phase 1 simulator boundary`,
            403,
            { goalId, agentId: agent.id, capabilityId: grant.capabilityId },
          );
        }
      }
    }
    const publication = this.runtime.capabilities.get("external.publish");
    if (
      publication.provider.id !== "aether.publication-simulator" ||
      publication.supportsDryRun !== true
    ) {
      throw new KernelError(
        "POLICY_DENIED",
        "The built-in no-effect publication simulator is not available",
        403,
        { goalId },
      );
    }
  }

  async execute(request: AlphaIpcRequest): Promise<AlphaIpcResponse> {
    try {
      switch (request.method) {
        case "alpha.hello":
          return success(request.requestId, AlphaHelloResultSchema, {
            selectedVersion: ALPHA_IPC_VERSION,
            serverName: "aetherd",
            serverVersion: ALPHA_SERVER_VERSION,
            mode: "phase1-alpha-non-authoritative",
            transport: "unix-seqpacket",
            methods: [...AlphaIpcMethodValues],
          });

        case "system.health": {
          let databaseStatus: "healthy" | "unhealthy" = "healthy";
          try {
            this.runtime.store.assertHealthy();
          } catch {
            databaseStatus = "unhealthy";
          }
          const deterministic = (await this.runtime.models.health()).find(
            ({ id }) => id === "deterministic.default",
          );
          const modelStatus =
            deterministic?.health.status === "available"
              ? "healthy"
              : "unhealthy";
          return success(request.requestId, AlphaSystemHealthResultSchema, {
            product: this.runtime.config.productName,
            version: ALPHA_SERVER_VERSION,
            status:
              databaseStatus === "healthy" && modelStatus === "healthy"
                ? "healthy"
                : "degraded",
            timestamp: new Date().toISOString(),
            uptimeSeconds: (Date.now() - this.startedAt) / 1_000,
            components: [
              {
                id: "sqlite",
                status: databaseStatus,
                message:
                  databaseStatus === "healthy"
                    ? "Alpha SQLite quick check passed"
                    : "Alpha SQLite quick check failed",
              },
              {
                id: "deterministic-model",
                status: modelStatus,
                message:
                  deterministic?.health.detail ??
                  "Deterministic provider is not registered",
              },
            ],
            metadata: {
              authority: "none",
              effects: "disabled",
              persistence: "sqlite",
              eventTransport: "poll",
              architecture: "typescript-modular-monolith",
            },
          });
        }

        case "demo.start": {
          const goal = this.createAlphaGoal(DEMO_INTENT);
          await this.runtime.compiler.compile(goal.id);
          this.assertCompiledAlphaBoundary(goal.id);
          this.runtime.scheduler.start(goal.id, {
            dryRun: true,
            maxConcurrency: 3,
          });
          return success(request.requestId, AlphaDemoStartResultSchema, {
            goalId: goal.id,
            status: "started",
            authority: "none",
            effects: "disabled",
          });
        }

        case "goal.create":
          return success(request.requestId, AlphaGoalCreateResultSchema, {
            goal: this.createAlphaGoal(request.params.intent),
          });

        case "goal.list": {
          const all = this.runtime.store
            .listGoals<GoalContract>()
            .map((goal) => GoalContractSchema.parse(goal))
            .filter(isAlphaGoal);
          const cursorIndex = request.params.cursor
            ? all.findIndex(({ id }) => id === request.params.cursor)
            : -1;
          if (request.params.cursor && cursorIndex === -1) {
            throw new KernelError(
              "VALIDATION_ERROR",
              "Goal cursor does not identify an alpha goal",
              400,
              { cursor: request.params.cursor },
            );
          }
          const start = cursorIndex + 1;
          const goals: GoalContract[] = [];
          for (const candidate of all.slice(
            start,
            start + request.params.limit,
          )) {
            const projected = {
              goals: [...goals, candidate],
              nextCursor: null,
              total: all.length,
            };
            if (
              goals.length > 0 &&
              Buffer.byteLength(JSON.stringify(projected), "utf8") >
                ALPHA_RESULT_BUDGET_BYTES
            ) {
              break;
            }
            goals.push(candidate);
          }
          const finalIndex = start + goals.length;
          return success(request.requestId, AlphaGoalListResultSchema, {
            goals,
            nextCursor:
              finalIndex < all.length ? (goals.at(-1)?.id ?? null) : null,
            total: all.length,
          });
        }

        case "goal.get":
          return success(request.requestId, AlphaGoalGetResultSchema, {
            goal: this.alphaGoal(request.params.goalId),
          });

        case "goal.detail":
          this.alphaGoal(request.params.goalId);
          return success(request.requestId, AlphaGoalDetailResultSchema, {
            detail: this.runtime.goalDetail(request.params.goalId),
          });

        case "goal.compile": {
          this.alphaGoal(request.params.goalId);
          const compilation = await this.runtime.compiler.compile(
            request.params.goalId,
          );
          this.assertCompiledAlphaBoundary(request.params.goalId);
          return success(request.requestId, AlphaGoalCompileResultSchema, {
            goal: compilation.goal,
          });
        }

        case "goal.run": {
          this.assertCompiledAlphaBoundary(request.params.goalId);
          const run = this.runtime.scheduler.start(request.params.goalId, {
            dryRun: true,
            maxConcurrency: 3,
          });
          return success(request.requestId, AlphaGoalRunResultSchema, {
            goal: run.goal,
            accepted: run.accepted,
            dryRun: true,
            effects: "disabled",
          });
        }

        case "goal.cancel":
          this.alphaGoal(request.params.goalId);
          return success(request.requestId, AlphaGoalCancelResultSchema, {
            goal: this.runtime.scheduler.cancel(
              request.params.goalId,
              request.params.reason,
            ),
          });

        case "event.poll": {
          this.alphaGoal(request.params.goalId);
          const events = [];
          for (const event of this.runtime.journal.list(
            request.params.goalId,
            request.params.afterSequence,
            request.params.limit,
          )) {
            const projected = {
              events: [...events, event],
              lastSequence: event.sequence,
            };
            if (
              events.length > 0 &&
              Buffer.byteLength(JSON.stringify(projected), "utf8") >
                ALPHA_RESULT_BUDGET_BYTES
            ) {
              break;
            }
            events.push(event);
          }
          return success(request.requestId, AlphaEventPollResultSchema, {
            events,
            lastSequence:
              events.at(-1)?.sequence ?? request.params.afterSequence,
          });
        }

        case "task.list":
          this.alphaGoal(request.params.goalId);
          return success(request.requestId, AlphaTaskListResultSchema, {
            tasks: this.runtime.goalDetail(request.params.goalId).tasks,
          });

        case "agent.list":
          this.alphaGoal(request.params.goalId);
          return success(request.requestId, AlphaAgentListResultSchema, {
            agents: this.runtime.goalDetail(request.params.goalId).agents,
          });

        case "artifact.list":
          this.alphaGoal(request.params.goalId);
          return success(request.requestId, AlphaArtifactListResultSchema, {
            artifacts: this.runtime.artifacts.listViews(request.params.goalId),
          });

        case "workspace.get":
          this.alphaGoal(request.params.goalId);
          return success(request.requestId, AlphaWorkspaceGetResultSchema, {
            workspace:
              this.runtime.store.getWorkspaceByGoal(request.params.goalId) ??
              null,
          });

        case "memory.list":
          return success(request.requestId, AlphaMemoryListResultSchema, {
            pages: this.runtime.memory.list({ limit: request.params.limit }),
          });

        case "memory.get": {
          this.alphaGoal(request.params.goalId);
          const resolution = this.runtime.memory.resolve({
            goalId: request.params.goalId,
            agentId: request.params.agentId,
            address: request.params.address,
            purpose: request.params.purpose,
            limit: 1,
          });
          const page = resolution.pages.find(
            (candidate) => candidate.page.address === request.params.address,
          );
          if (!page) {
            throw new KernelError(
              "POLICY_DENIED",
              "The requested context page is not available to that alpha agent",
              403,
              { address: request.params.address },
            );
          }
          return success(request.requestId, AlphaMemoryGetResultSchema, {
            page,
          });
        }

        case "capability.list":
          return success(request.requestId, AlphaCapabilityListResultSchema, {
            capabilities: this.runtime.capabilities
              .list()
              .filter(({ id }) => alphaCapabilityIds.has(id)),
          });

        case "approval.list": {
          const approvals = this.runtime.store
            .listApprovals<ApprovalRequestRecord>(
              request.params.goalId ? { goalId: request.params.goalId } : {},
            )
            .filter((approval) => {
              try {
                return isAlphaGoal(
                  this.runtime.store.getGoal<GoalContract>(approval.goalId),
                );
              } catch {
                return false;
              }
            });
          return success(request.requestId, AlphaApprovalListResultSchema, {
            approvals,
          });
        }

        case "approval.simulateDecision": {
          const approval =
            this.runtime.store.getApproval<ApprovalRequestRecord>(
              request.params.approvalId,
            );
          this.assertCompiledAlphaBoundary(approval.goalId);
          const capability = this.runtime.capabilities.get(
            approval.capabilityId,
          );
          if (
            approval.status !== "pending" ||
            approval.capabilityId !== "external.publish" ||
            approval.inputs.dryRun !== true ||
            capability.provider.id !== "aether.publication-simulator" ||
            capability.supportsDryRun !== true
          ) {
            throw new KernelError(
              "POLICY_DENIED",
              "Phase 1 can decide only a pending request for the built-in no-effect publication simulator",
              403,
              {
                approvalId: approval.id,
                capabilityId: approval.capabilityId,
              },
            );
          }
          const decided = this.runtime.policy.decide(
            approval.id,
            request.params.outcome,
            "local.alpha-user",
            request.params.reason ?? "Phase 1 simulated user decision",
          );
          this.runtime.scheduler.resumeApproval(decided);
          return success(
            request.requestId,
            AlphaApprovalSimulateDecisionResultSchema,
            {
              approval: decided,
              simulated: true,
              externalSideEffectPerformed: false,
            },
          );
        }

        case "model.list": {
          const providers = (await this.runtime.models.health()).filter(
            ({ id }) => id === "deterministic.default",
          );
          const models: ModelDescriptor[] = providers.map((provider) => ({
            providerId: provider.id,
            providerName: provider.displayName,
            modelId: provider.model,
            displayName: provider.displayName,
            execution: "local",
            features: [
              ...(provider.capabilities.structuredCompletion
                ? (["structured_completion"] as const)
                : []),
              ...(provider.capabilities.streaming
                ? (["streaming_completion"] as const)
                : []),
              ...(provider.capabilities.tools
                ? (["tool_completion"] as const)
                : []),
            ],
            inputCostPerMillionTokensUsd: provider.cost.inputPerMillionTokens,
            outputCostPerMillionTokensUsd: provider.cost.outputPerMillionTokens,
            privacyClassification: "local",
            configured: provider.configured,
            health:
              provider.health.status === "available"
                ? "healthy"
                : provider.health.status === "degraded"
                  ? "degraded"
                  : "unhealthy",
          }));
          return success(request.requestId, AlphaModelListResultSchema, {
            models,
          });
        }
      }
    } catch (error) {
      return kernelFailure(request.requestId, error);
    }
  }
}

export class AlphaIpcSession {
  private helloComplete = false;

  constructor(private readonly dispatcher: AlphaIpcDispatcher) {}

  async dispatch(value: unknown): Promise<AlphaDispatchOutcome> {
    const requestId = requestIdFrom(value);
    const rateFailure = this.dispatcher.admit(requestId);
    if (rateFailure) {
      return {
        response: rateFailure,
        close: false,
      };
    }

    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return {
        response: failure(
          requestId,
          "invalid_request",
          "Each packet must contain one JSON request object",
        ),
        close: true,
      };
    }
    const probe = value as Record<string, unknown>;
    if (probe.protocol !== ALPHA_IPC_PROTOCOL) {
      return {
        response: failure(
          requestId,
          "invalid_request",
          "The IPC protocol identifier is invalid",
        ),
        close: true,
      };
    }
    if (probe.version !== ALPHA_IPC_VERSION) {
      return {
        response: failure(
          requestId,
          "unsupported_version",
          "The requested envelope version is not supported",
          { supportedVersions: [ALPHA_IPC_VERSION] },
        ),
        close: true,
      };
    }
    if (
      typeof probe.method !== "string" ||
      !(AlphaIpcMethodValues as readonly string[]).includes(probe.method)
    ) {
      return {
        response: failure(
          requestId,
          "method_not_allowed",
          "The method is outside the Phase 1 fixed registry",
        ),
        close: !this.helloComplete,
      };
    }

    const parsed = AlphaIpcRequestSchema.safeParse(value);
    if (!parsed.success) {
      return {
        response: failure(
          requestId,
          "invalid_request",
          "The request does not match its strict method schema",
          { issues: jsonDetails(parsed.error.issues).value ?? [] },
        ),
        close: true,
      };
    }
    const request = parsed.data;
    const fingerprint = canonicalJson(request);

    if (!this.helloComplete && request.method !== "alpha.hello") {
      return {
        response: failure(
          request.requestId,
          "invalid_request",
          "alpha.hello must be the first request on a connection",
        ),
        close: true,
      };
    }
    if (request.method === "alpha.hello") {
      if (this.helloComplete) {
        return {
          response: failure(
            request.requestId,
            "conflict",
            "alpha.hello may be sent only once per connection",
          ),
          close: true,
        };
      }
      if (!request.params.supportedVersions.includes(ALPHA_IPC_VERSION)) {
        return {
          response: failure(
            request.requestId,
            "unsupported_version",
            "Client and server have no mutually supported protocol version",
            { supportedVersions: [ALPHA_IPC_VERSION] },
          ),
          close: true,
        };
      }
      // Reserve the session synchronously so pipelined packets cannot bypass
      // the first-message requirement while the HELLO response is pending.
      this.helloComplete = true;
    }
    return this.dispatcher.dispatchValidated(request, fingerprint);
  }
}
