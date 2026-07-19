import {
  AetherApi,
  ApiError,
  openAlphaGoalEventPoll,
  openGoalEventStream,
  type EventSourceLike,
} from "./client";
import { AlphaBridge } from "./alpha-bridge";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function canonicalGoal(status = "cancelled") {
  return {
    metadata: { contractVersion: "1.0.0", labels: {} },
    id: "goal-1",
    userIntent: "Launch a tool",
    desiredOutcomes: [
      { id: "outcome-1", description: "A launch plan exists", required: true },
    ],
    constraints: [],
    completionCriteria: [
      {
        id: "criterion-1",
        description: "Plan artifact exists",
        kind: "artifact_exists",
        target: null,
        required: true,
      },
    ],
    approvalPolicy: {
      mode: "risk_based",
      requireApprovalFor: ["external_write"],
      minimumRisk: "high",
      allowAgentSelfApproval: false,
      approvalTimeoutSeconds: null,
    },
    privacyPolicy: {
      classification: "internal",
      allowedExecution: ["local"],
      allowedProviderIds: [],
      allowProviderRetention: false,
      redactBeforeRemote: true,
    },
    resourceBudget: {
      maxAgents: 8,
      maxModelRequests: 20,
      maxTokens: 100_000,
      maxWallClockSeconds: 3600,
      maxCostUsd: 0,
    },
    preferredModelPolicy: {
      preferredProviderId: null,
      preferredModelId: null,
      requireLocal: true,
      allowFallback: true,
      requiredFeatures: [],
    },
    status,
    createdAt: "2026-07-19T00:00:00.000Z",
    updatedAt: "2026-07-19T00:00:00.000Z",
    completedAt: null,
    failureReason: null,
  };
}

describe("AetherApi", () => {
  it("preserves the browser receiver when using the default fetch implementation", async () => {
    const originalFetch = globalThis.fetch;
    const receiverAwareFetch = vi.fn(function (this: typeof globalThis) {
      if (this !== globalThis) throw new TypeError("Illegal invocation");
      return Promise.resolve(jsonResponse({ data: [] }));
    });
    globalThis.fetch = receiverAwareFetch as typeof fetch;
    try {
      await expect(new AetherApi().listGoals()).resolves.toEqual([]);
      expect(receiverAwareFetch).toHaveBeenCalledOnce();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("unwraps kernel resource envelopes and sends schema-valid transition bodies", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ data: canonicalGoal() }));
    const client = new AetherApi("/kernel", fetcher);
    const result = await client.cancelGoal("goal-1");
    expect(result.id).toBe("goal-1");
    expect(fetcher).toHaveBeenCalledWith(
      "/kernel/v1/goals/goal-1/cancel",
      expect.objectContaining({ method: "POST" }),
    );
    const request = fetcher.mock.calls[0][1];
    expect(JSON.parse(String(request?.body))).toEqual({
      reason: "Cancelled by the local user from the desktop control plane.",
    });
  });

  it("preserves typed error metadata", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: "invalid_state_transition",
            message: "Goal is already running",
            requestId: "req-123",
          },
        },
        409,
      ),
    );
    const client = new AetherApi("", fetcher);
    await expect(client.runGoal("goal-1")).rejects.toMatchObject({
      status: 409,
      code: "invalid_state_transition",
      requestId: "req-123",
    } satisfies Partial<ApiError>);
  });

  it("scopes full context reads through goal, agent, and purpose", async () => {
    const address = "ctx://goals/goal-1/launch";
    const contentHash = `sha256:${"0".repeat(64)}`;
    const page = {
      address,
      type: "semantic",
      summary: "Launch context",
      fullContentRef: "memory://goal-1/launch",
      provenance: {
        sourceType: "goal",
        sourceId: "goal-1",
        createdBy: "kernel",
        capturedAt: "2026-07-19T00:00:00.000Z",
        derivation: [],
      },
      confidence: 1,
      importance: 1,
      privacyClassification: "internal",
      accessPolicy: {
        allowedGoalIds: ["goal-1"],
        allowedAgentIds: ["agent-1"],
        requiredCapabilities: ["memory.read"],
        providerUse: "local_only",
      },
      relationships: [],
      createdAt: "2026-07-19T00:00:00.000Z",
      updatedAt: "2026-07-19T00:00:00.000Z",
      lastAccessedAt: "2026-07-19T00:00:00.000Z",
      contentHash,
      version: 1,
    };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        data: {
          page,
          content: {
            address,
            version: 1,
            contentHash,
            contentType: "text/plain",
            encoding: "utf8",
            content: "Trusted content",
          },
        },
      }),
    );
    const client = new AetherApi("/kernel", fetcher);
    await client.getMemoryPage(address, {
      goalId: "goal-1",
      agentId: "agent-1",
      purpose: "user_inspection",
    });
    expect(fetcher.mock.calls[0][0]).toBe(
      "/kernel/v1/memory/pages/ctx%3A%2F%2Fgoals%2Fgoal-1%2Flaunch?goalId=goal-1&agentId=agent-1&purpose=user_inspection",
    );
  });
});

describe("goal event stream", () => {
  it("reconnects with fallback refresh and delivers valid journal frames", () => {
    vi.useFakeTimers();
    const sources: EventSourceLike[] = [];
    const factory = vi.fn(() => {
      const source: EventSourceLike = {
        onopen: null,
        onmessage: null,
        onerror: null,
        close: vi.fn(),
      };
      sources.push(source);
      return source;
    });
    const onEvent = vi.fn();
    const onStatus = vi.fn();
    const onFallbackRefresh = vi.fn();
    const close = openGoalEventStream(
      "/events",
      { onEvent, onStatus, onFallbackRefresh },
      factory,
    );
    sources[0].onopen?.(new Event("open"));
    sources[0].onmessage?.(
      new MessageEvent("message", {
        data: JSON.stringify({
          id: "evt-1",
          sequence: 1,
          type: "goal.compiled",
          aggregateType: "goal",
          aggregateId: "goal-1",
          goalId: "goal-1",
          agentId: null,
          taskId: null,
          actor: { type: "system", id: "kernel" },
          timestamp: "2026-07-19T00:00:00.000Z",
          correlationId: "correlation-1",
          causationId: null,
          payload: {},
        }),
      }),
    );
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ id: "evt-1", type: "goal.compiled" }),
    );
    sources[0].onerror?.(new Event("error"));
    expect(onFallbackRefresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1_000);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(factory).toHaveBeenLastCalledWith("/events?afterSequence=1");
    close();
    vi.useRealTimers();
  });

  it("polls packaged events with an acknowledged sequence cursor", async () => {
    vi.useFakeTimers();
    const requests: unknown[] = [];
    const event = {
      id: "evt-alpha-1",
      sequence: 1,
      type: "goal.created" as const,
      aggregateType: "goal" as const,
      aggregateId: "goal-1",
      goalId: "goal-1",
      agentId: null,
      taskId: null,
      actor: { type: "system" as const, id: "aetherd" },
      timestamp: "2026-07-19T00:00:00.000Z",
      correlationId: "correlation-1",
      causationId: null,
      payload: {},
    };
    let callCount = 0;
    const bridge = new AlphaBridge(
      async <T>(_command: string, args?: Record<string, unknown>) => {
        requests.push(args);
        callCount += 1;
        return {
          events: callCount === 1 ? [event] : [],
          lastSequence: 1,
        } as T;
      },
    );
    const onEvent = vi.fn();
    const close = openAlphaGoalEventPoll(
      "goal-1",
      { onEvent, onStatus: vi.fn() },
      bridge,
      3_000,
    );

    await flushPromises();
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ id: "evt-alpha-1", sequence: 1 }),
    );
    await vi.advanceTimersByTimeAsync(3_000);
    await flushPromises();
    expect(requests[1]).toEqual({
      request: {
        method: "event.poll",
        params: { goalId: "goal-1", afterSequence: 1, limit: 250 },
      },
    });
    close();
    vi.useRealTimers();
  });
});

async function flushPromises(): Promise<void> {
  for (let index = 0; index < 6; index += 1) await Promise.resolve();
}
