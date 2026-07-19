import {
  asArray,
  normalizeArtifact,
  normalizeEvent,
  normalizeGoal,
  normalizeTask,
  normalizeWorkspaceManifest,
  unwrapData,
} from "../domain/normalize";
import type {
  AgentView,
  ApiErrorBody,
  ApprovalView,
  ArtifactView,
  CapabilityView,
  ContextPageView,
  CreateGoalRequest,
  GoalView,
  JournalEventView,
  ModelView,
  RawVerificationResult,
  RawContextPageFullView,
  SystemHealthView,
  TaskView,
  WorkspaceView,
} from "../domain/types";
import { DEMO_GOAL, PRODUCT_NAME } from "../config";
import {
  AgentProcessSchema,
  ApprovalRequestSchema,
  ArtifactViewSchema,
  CapabilityManifestSchema,
  ContextPageSchema,
  ContextPageViewSchema,
  GoalContractSchema,
  GoalDetailSchema,
  JournalEventSchema,
  MemoryResolveResponseSchema,
  ModelDescriptorSchema,
  SystemHealthSchema,
  TaskNodeSchema,
  type MemoryResolveRequest,
  type MemoryResolveResponse,
} from "@aether-os/contracts";
import {
  AlphaBridgeError,
  alphaBridge,
  type AlphaBridge,
} from "./alpha-bridge";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(status: number, body: ApiErrorBody | null, fallback: string) {
    const detail = body?.error;
    super(detail?.message ?? body?.message ?? fallback);
    this.name = "ApiError";
    this.status = status;
    this.code = detail?.code ?? `http_${status}`;
    this.details = detail?.details;
    this.requestId = detail?.requestId;
  }
}

export class ContractValidationError extends Error {
  constructor(
    readonly resource: string,
    readonly issues: unknown,
  ) {
    super(`The kernel returned an invalid ${resource} contract.`);
    this.name = "ContractValidationError";
  }
}

export interface RequestOptions extends RequestInit {
  signal?: AbortSignal;
}

export class AetherApi {
  readonly baseUrl: string;
  readonly isNativeAlpha: boolean;
  private readonly fetcher: typeof fetch;
  private readonly nativeBridge: AlphaBridge | null;

  constructor(
    baseUrl = import.meta.env.VITE_API_URL ?? "",
    fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
    nativeBridge: AlphaBridge | null = alphaBridge,
  ) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.fetcher = fetcher;
    this.nativeBridge = nativeBridge;
    this.isNativeAlpha = nativeBridge !== null;
  }

  async createGoal(input: CreateGoalRequest): Promise<GoalView> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("goal.create", {
        intent: input.intent,
      });
      return normalizeGoal(result.goal);
    }
    const raw = pickResource(
      await this.request("/v1/goals", {
        method: "POST",
        body: JSON.stringify(input),
      }),
      "goal",
    );
    return normalizeGoal(requireContract(GoalContractSchema, raw, "goal"));
  }

  async listGoals(): Promise<GoalView[]> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("goal.list", { limit: 50 });
      return result.goals.map(normalizeGoal);
    }
    return asArray<unknown>(await this.request("/v1/goals")).map((item) =>
      normalizeGoal(requireContract(GoalContractSchema, item, "goal")),
    );
  }

  async getGoal(id: string): Promise<GoalView> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("goal.get", { goalId: id });
      return normalizeGoal(result.goal);
    }
    const raw = pickResource(
      await this.request(`/v1/goals/${encodeURIComponent(id)}`),
      "goal",
    );
    return normalizeGoal(requireContract(GoalContractSchema, raw, "goal"));
  }

  async getGoalDetail(
    id: string,
  ): Promise<{ goal: GoalView; verification: RawVerificationResult | null }> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("goal.detail", {
        goalId: id,
      });
      return {
        goal: normalizeGoal(result.detail.goal),
        verification: result.detail.verification,
      };
    }
    const detail = requireContract(
      GoalDetailSchema,
      unwrapData(await this.request(`/v1/goals/${encodeURIComponent(id)}`)),
      "goal detail",
    );
    return {
      goal: normalizeGoal(detail.goal),
      verification: detail.verification,
    };
  }

  async compileGoal(id: string): Promise<GoalView> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("goal.compile", {
        goalId: id,
      });
      return normalizeGoal(result.goal);
    }
    const raw = pickResource(
      await this.request(`/v1/goals/${encodeURIComponent(id)}/compile`, {
        method: "POST",
        body: JSON.stringify({ force: false }),
      }),
      "goal",
    );
    return normalizeGoal(requireContract(GoalContractSchema, raw, "goal"));
  }

  async runGoal(id: string): Promise<GoalView> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("goal.run", { goalId: id });
      return normalizeGoal(result.goal);
    }
    const raw = pickResource(
      await this.request(`/v1/goals/${encodeURIComponent(id)}/run`, {
        method: "POST",
        body: JSON.stringify({ dryRun: false }),
      }),
      "goal",
    );
    return normalizeGoal(requireContract(GoalContractSchema, raw, "goal"));
  }

  async cancelGoal(id: string): Promise<GoalView> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("goal.cancel", {
        goalId: id,
        reason: "Cancelled by the local user from the packaged Alpha Hub.",
      });
      return normalizeGoal(result.goal);
    }
    const raw = pickResource(
      await this.request(`/v1/goals/${encodeURIComponent(id)}/cancel`, {
        method: "POST",
        body: JSON.stringify({
          reason: "Cancelled by the local user from the desktop control plane.",
        }),
      }),
      "goal",
    );
    return normalizeGoal(requireContract(GoalContractSchema, raw, "goal"));
  }

  async listGoalEvents(id: string): Promise<JournalEventView[]> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("event.poll", {
        goalId: id,
        afterSequence: 0,
        limit: 250,
      });
      return result.events
        .map((event) => normalizeEvent(event))
        .filter((event): event is JournalEventView => event !== null);
    }
    return asArray<unknown>(
      await this.request(`/v1/goals/${encodeURIComponent(id)}/events`),
    )
      .map((item) =>
        normalizeEvent(
          requireContract(JournalEventSchema, item, "journal event"),
        ),
      )
      .filter((event): event is JournalEventView => event !== null);
  }

  async listAgents(id: string): Promise<AgentView[]> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("agent.list", { goalId: id });
      return result.agents.map((agent) => ({ ...agent }));
    }
    return asArray<unknown>(
      await this.request(`/v1/goals/${encodeURIComponent(id)}/agents`),
    ).map((item) => ({
      ...requireContract(AgentProcessSchema, item, "agent process"),
    }));
  }

  async listTasks(id: string): Promise<TaskView[]> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("task.list", { goalId: id });
      return result.tasks.map(normalizeTask);
    }
    return asArray<unknown>(
      await this.request(`/v1/goals/${encodeURIComponent(id)}/tasks`),
    ).map((item) =>
      normalizeTask(requireContract(TaskNodeSchema, item, "task node")),
    );
  }

  async listArtifacts(id: string): Promise<ArtifactView[]> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("artifact.list", {
        goalId: id,
      });
      return result.artifacts.map(normalizeArtifact);
    }
    return asArray<unknown>(
      await this.request(`/v1/goals/${encodeURIComponent(id)}/artifacts`),
    ).map((item) =>
      normalizeArtifact(
        requireContract(ArtifactViewSchema, item, "artifact view"),
      ),
    );
  }

  async getWorkspace(id: string): Promise<WorkspaceView | null> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("workspace.get", {
        goalId: id,
      });
      return normalizeWorkspaceManifest(result.workspace);
    }
    return normalizeWorkspaceManifest(
      await this.request(`/v1/goals/${encodeURIComponent(id)}/workspace`),
    );
  }

  async listMemoryPages(): Promise<ContextPageView[]> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("memory.list", {
        limit: 100,
      });
      return result.pages.map((page) => ({ ...page }));
    }
    return asArray<unknown>(await this.request("/v1/memory/pages")).map(
      (item) => ({
        ...requireContract(ContextPageSchema, item, "context page"),
      }),
    );
  }

  async getMemoryPage(
    address: string,
    scope: { goalId: string; agentId: string; purpose: string },
  ): Promise<RawContextPageFullView> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("memory.get", {
        address,
        ...scope,
      });
      return result.page;
    }
    const query = new URLSearchParams(scope);
    const view = requireContract(
      ContextPageViewSchema,
      unwrapData(
        await this.request(
          `/v1/memory/pages/${encodeURIComponent(address)}?${query.toString()}`,
        ),
      ),
      "context page view",
    );
    return view;
  }

  async resolveMemory(
    query: MemoryResolveRequest,
  ): Promise<MemoryResolveResponse> {
    if (this.nativeBridge) {
      throw new AlphaBridgeError(
        "alpha_non_authoritative",
        "Phase 1 permits bounded memory reads but cannot resolve or mutate semantic memory.",
        { goalId: query.goalId },
      );
    }
    return requireContract(
      MemoryResolveResponseSchema,
      unwrapData(
        await this.request("/v1/memory/resolve", {
          method: "POST",
          body: JSON.stringify(query),
        }),
      ),
      "memory resolution",
    );
  }

  async listCapabilities(): Promise<CapabilityView[]> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("capability.list", {});
      return result.capabilities.map((capability) => ({
        ...capability,
        name: capability.id,
        risk: capability.riskClass,
        approvalRequired: capability.confirmation.required,
      }));
    }
    return asArray<unknown>(await this.request("/v1/capabilities")).map(
      (item) => {
        const capability = requireContract(
          CapabilityManifestSchema,
          item,
          "capability manifest",
        );
        return {
          ...capability,
          name: capability.id,
          risk: capability.riskClass,
          approvalRequired: capability.confirmation.required,
        };
      },
    );
  }

  async listApprovals(): Promise<ApprovalView[]> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("approval.list", {});
      return result.approvals.map((approval) => ({ ...approval }));
    }
    return asArray<unknown>(await this.request("/v1/approvals")).map(
      (item) => ({
        ...requireContract(ApprovalRequestSchema, item, "approval request"),
      }),
    );
  }

  async approve(id: string): Promise<ApprovalView> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("approval.simulateDecision", {
        approvalId: id,
        outcome: "approved",
        reason: "Approved in the Phase 1 publication simulation.",
      });
      return {
        ...result.approval,
        simulated: result.simulated,
        externalSideEffectPerformed: result.externalSideEffectPerformed,
      };
    }
    const raw = pickResource(
      await this.request(`/v1/approvals/${encodeURIComponent(id)}/approve`, {
        method: "POST",
        body: JSON.stringify({ reason: "Approved by the local user." }),
      }),
      "approval",
    );
    return {
      ...requireContract(ApprovalRequestSchema, raw, "approval request"),
    };
  }

  async reject(id: string): Promise<ApprovalView> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("approval.simulateDecision", {
        approvalId: id,
        outcome: "rejected",
        reason: "Rejected in the Phase 1 publication simulation.",
      });
      return {
        ...result.approval,
        simulated: result.simulated,
        externalSideEffectPerformed: result.externalSideEffectPerformed,
      };
    }
    const raw = pickResource(
      await this.request(`/v1/approvals/${encodeURIComponent(id)}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: "Rejected by the local user." }),
      }),
      "approval",
    );
    return {
      ...requireContract(ApprovalRequestSchema, raw, "approval request"),
    };
  }

  async listModels(): Promise<ModelView[]> {
    if (this.nativeBridge) {
      const result = await this.nativeBridge.call("model.list", {});
      return result.models.map((model) => ({
        ...model,
        id: model.modelId,
        name: model.displayName,
        provider: model.providerName,
        status: model.health,
      }));
    }
    return asArray<unknown>(await this.request("/v1/models")).map((item) => {
      const model = requireContract(
        ModelDescriptorSchema,
        item,
        "model descriptor",
      );
      return {
        ...model,
        id: model.modelId,
        name: model.displayName,
        provider: model.providerName,
        status: model.health,
      };
    });
  }

  async getHealth(): Promise<SystemHealthView> {
    if (this.nativeBridge) {
      return this.nativeBridge.call("system.health", {});
    }
    return {
      ...requireContract(
        SystemHealthSchema,
        unwrapData(await this.request("/v1/system/health")),
        "system health",
      ),
    };
  }

  eventUrl(goalId: string): string {
    if (this.nativeBridge) return `aether-alpha:${encodeURIComponent(goalId)}`;
    return `${this.baseUrl}/v1/goals/${encodeURIComponent(goalId)}/events`;
  }

  async startDemo(): Promise<GoalView> {
    if (this.nativeBridge) {
      const started = await this.nativeBridge.call("demo.start", {});
      return this.getGoal(started.goalId);
    }
    const created = await this.createGoal({ intent: DEMO_GOAL });
    const compiled = await this.compileGoal(created.id);
    return this.runGoal(compiled.id);
  }

  private async request(
    path: string,
    options: RequestOptions = {},
  ): Promise<unknown> {
    const response = await this.fetcher(`${this.baseUrl}${path}`, {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });
    if (!response.ok) {
      const body = await parseJson<ApiErrorBody>(response);
      throw new ApiError(
        response.status,
        body,
        `${PRODUCT_NAME} request failed (${response.status})`,
      );
    }
    if (response.status === 204) return null;
    return parseJson(response);
  }
}

function pickResource<T>(body: unknown, key: string): T {
  const value = unwrapData<unknown>(body);
  if (value && typeof value === "object" && key in value) {
    return (value as Record<string, unknown>)[key] as T;
  }
  return value as T;
}

async function parseJson<T = unknown>(response: Response): Promise<T | null> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(
      response.status,
      null,
      "Kernel returned an invalid response",
    );
  }
}

export type StreamStatus = "connecting" | "live" | "reconnecting" | "offline";

export interface GoalEventStreamCallbacks {
  onEvent: (event: JournalEventView) => void;
  onStatus: (status: StreamStatus) => void;
  onFallbackRefresh?: () => void | Promise<void>;
}

export interface EventSourceLike {
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent<string>) => void) | null;
  onerror: ((event: Event) => void) | null;
  close: () => void;
}

export type EventSourceFactory = (url: string) => EventSourceLike;

export function openGoalEventStream(
  url: string,
  callbacks: GoalEventStreamCallbacks,
  factory: EventSourceFactory = (streamUrl) => new EventSource(streamUrl),
): () => void {
  if (url.startsWith("aether-alpha:") && alphaBridge) {
    return openAlphaGoalEventPoll(
      decodeURIComponent(url.slice("aether-alpha:".length)),
      callbacks,
      alphaBridge,
    );
  }
  let source: EventSourceLike | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let fallbackTimer: ReturnType<typeof setInterval> | null = null;
  let attempt = 0;
  let lastSequence = 0;
  let stopped = false;

  const enableFallback = () => {
    void callbacks.onFallbackRefresh?.();
    if (!fallbackTimer && callbacks.onFallbackRefresh) {
      fallbackTimer = setInterval(
        () => void callbacks.onFallbackRefresh?.(),
        5_000,
      );
    }
  };

  const connect = () => {
    if (stopped) return;
    callbacks.onStatus(attempt === 0 ? "connecting" : "reconnecting");
    const streamUrl =
      lastSequence > 0
        ? `${url}${url.includes("?") ? "&" : "?"}afterSequence=${lastSequence}`
        : url;
    source = factory(streamUrl);
    source.onopen = () => {
      attempt = 0;
      callbacks.onStatus("live");
      if (fallbackTimer) clearInterval(fallbackTimer);
      fallbackTimer = null;
    };
    source.onmessage = (message) => {
      try {
        const event = normalizeEvent(
          requireContract(
            JournalEventSchema,
            JSON.parse(message.data),
            "journal event",
          ),
        );
        if (event) {
          lastSequence = Math.max(lastSequence, event.sequence ?? 0);
          callbacks.onEvent(event);
        }
      } catch {
        // Ignore malformed frames and recover trusted state through the typed API.
        void callbacks.onFallbackRefresh?.();
      }
    };
    source.onerror = () => {
      source?.close();
      source = null;
      if (stopped) return;
      attempt += 1;
      callbacks.onStatus(attempt > 4 ? "offline" : "reconnecting");
      enableFallback();
      reconnectTimer = setTimeout(
        connect,
        Math.min(1_000 * 2 ** (attempt - 1), 15_000),
      );
    };
  };

  connect();
  return () => {
    stopped = true;
    source?.close();
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (fallbackTimer) clearInterval(fallbackTimer);
  };
}

export function openAlphaGoalEventPoll(
  goalId: string,
  callbacks: GoalEventStreamCallbacks,
  bridge: AlphaBridge,
  pollIntervalMs = 3_000,
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSequence = 0;
  let failures = 0;

  const schedule = (delay: number) => {
    if (!stopped) timer = setTimeout(() => void poll(), delay);
  };
  const poll = async () => {
    if (stopped) return;
    callbacks.onStatus(
      failures === 0 && lastSequence === 0 ? "connecting" : "reconnecting",
    );
    try {
      const result = await bridge.call("event.poll", {
        goalId,
        afterSequence: lastSequence,
        limit: 250,
      });
      if (stopped) return;
      failures = 0;
      callbacks.onStatus("live");
      for (const raw of result.events) {
        const event = normalizeEvent(raw);
        if (!event || (event.sequence ?? 0) <= lastSequence) continue;
        lastSequence = event.sequence ?? lastSequence;
        callbacks.onEvent(event);
      }
      lastSequence = Math.max(lastSequence, result.lastSequence);
      schedule(pollIntervalMs);
    } catch {
      if (stopped) return;
      failures += 1;
      callbacks.onStatus(failures > 4 ? "offline" : "reconnecting");
      void callbacks.onFallbackRefresh?.();
      schedule(
        Math.min(pollIntervalMs * 2 ** Math.min(failures - 1, 3), 15_000),
      );
    }
  };

  void poll();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

export const api = new AetherApi();

interface ContractSchema<T> {
  safeParse: (
    input: unknown,
  ) =>
    { success: true; data: T } | { success: false; error: { issues: unknown } };
}

function requireContract<T>(
  schema: ContractSchema<T>,
  input: unknown,
  resource: string,
): T {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new ContractValidationError(resource, result.error.issues);
  return result.data;
}
