import { existsSync } from "node:fs";
import cors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import {
  ApprovalDecisionRequestSchema,
  CompileGoalRequestSchema,
  CreateGoalRequestSchema,
  EventCursorQuerySchema,
  GoalQuerySchema,
  MemoryResolveRequestSchema,
  RunGoalRequestSchema,
  SynthesisRequestSchema,
  type GoalContract,
  type ModelDescriptor,
} from "@aether-os/contracts";
import { z } from "zod";
import type { ApprovalRequestRecord } from "./capabilities/policy.js";
import { KernelError } from "./errors.js";
import { DEMO_INTENT } from "./goals/goal-compiler.js";
import type { KernelJournalEvent } from "./events/journal.js";
import { AetherRuntime, type RuntimeOptions } from "./runtime.js";

const VERSION = "0.1.0";
const startedAt = Date.now();

const goalParamsSchema = z.strictObject({ goalId: z.string().min(3).max(128) });
const approvalParamsSchema = z.strictObject({
  approvalId: z.string().min(3).max(128),
});
const artifactParamsSchema = z.strictObject({
  artifactId: z.string().min(3).max(128),
});
const addressParamsSchema = z.strictObject({
  encodedAddress: z.string().min(1).max(2048),
});
const contextViewQuerySchema = z.strictObject({
  goalId: z.string().min(3).max(128),
  agentId: z.string().min(3).max(128),
  purpose: z.string().min(1).max(1000),
});
const memoryQuerySchema = z.strictObject({
  type: z.string().optional(),
  privacyClassification: z.string().optional(),
  query: z.string().max(4000).optional(),
  limit: z.coerce.number().int().positive().max(500).default(100),
});
const approvalQuerySchema = z.strictObject({
  goalId: z.string().min(3).optional(),
  status: z
    .enum(["pending", "approved", "rejected", "expired", "cancelled"])
    .optional(),
});
const demoRequestSchema = z.strictObject({
  autoRun: z.boolean().default(true),
});

const errorCodeMap: Record<string, string> = {
  VALIDATION_ERROR: "validation_failed",
  NOT_FOUND: "not_found",
  INVALID_STATE_TRANSITION: "invalid_state_transition",
  CONFLICT: "conflict",
  POLICY_DENIED: "permission_denied",
  APPROVAL_REQUIRED: "approval_required",
  BUDGET_EXCEEDED: "budget_exceeded",
  MODEL_PROVIDER_ERROR: "provider_unavailable",
  INTERNAL_ERROR: "internal_error",
};

function page<T>(
  data: T[],
  total = data.length,
  nextCursor: string | null = null,
): { data: T[]; page: { nextCursor: string | null; total: number } } {
  return { data, page: { nextCursor, total } };
}

function safeRequestId(value: string): string {
  const sanitized = `request_${value}`.replaceAll(/[^A-Za-z0-9._:-]/g, "_");
  return sanitized.slice(0, 128);
}

function decodeAddress(encodedAddress: string): string {
  try {
    return decodeURIComponent(encodedAddress);
  } catch {
    throw new KernelError(
      "VALIDATION_ERROR",
      "Context address is not valid URL encoding",
      400,
    );
  }
}

function sendSse(raw: NodeJS.WritableStream, event: KernelJournalEvent): void {
  // Deliberately use the default SSE "message" event so EventSource.onmessage
  // receives every canonical JournalEvent; its domain type remains in JSON.
  raw.write(`id: ${event.sequence}\ndata: ${JSON.stringify(event)}\n\n`);
}

export interface BuildServerOptions {
  runtime?: AetherRuntime;
  runtimeOptions?: RuntimeOptions;
  logger?: boolean;
  serveStatic?: boolean;
}

export async function buildServer(
  options: BuildServerOptions = {},
): Promise<FastifyInstance> {
  const runtime = options.runtime ?? new AetherRuntime(options.runtimeOptions);
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 1_048_576,
    requestTimeout: 30_000,
    trustProxy: false,
  });
  app.decorate("aetherRuntime", runtime);
  await app.register(cors, {
    origin(origin, callback) {
      callback(null, !origin || runtime.config.corsOrigins.includes(origin));
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["content-type", "last-event-id", "x-aether-user-id"],
    credentials: false,
  });
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header(
      "content-security-policy",
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    );
    return payload;
  });
  app.setErrorHandler((error, request, reply) => {
    const possibleIssues = (error as { issues?: unknown }).issues;
    const kernelError =
      error instanceof KernelError
        ? error
        : possibleIssues
          ? new KernelError(
              "VALIDATION_ERROR",
              "Request validation failed",
              400,
              { issues: possibleIssues },
            )
          : new KernelError(
              "INTERNAL_ERROR",
              "The kernel could not complete the request",
              500,
            );
    if (kernelError.statusCode >= 500) request.log.error(error);
    const details =
      kernelError.details && typeof kernelError.details === "object"
        ? (JSON.parse(JSON.stringify(kernelError.details)) as Record<
            string,
            unknown
          >)
        : {};
    void reply.status(kernelError.statusCode).send({
      error: {
        code: errorCodeMap[kernelError.code] ?? "internal_error",
        message: kernelError.message,
        details,
        requestId: safeRequestId(request.id),
      },
    });
  });

  app.get("/v1/system/health", async () => {
    let databaseStatus: "healthy" | "unhealthy" = "healthy";
    try {
      runtime.store.assertHealthy();
    } catch {
      databaseStatus = "unhealthy";
    }
    const modelHealth = await runtime.models.health();
    const deterministic = modelHealth.find(
      ({ provider }) => provider === "deterministic",
    );
    const status =
      databaseStatus === "healthy" &&
      deterministic?.health.status === "available"
        ? "healthy"
        : "degraded";
    return {
      data: {
        product: runtime.config.productName,
        version: VERSION,
        status,
        timestamp: new Date().toISOString(),
        uptimeSeconds: (Date.now() - startedAt) / 1_000,
        components: [
          {
            id: "sqlite",
            status: databaseStatus,
            message:
              databaseStatus === "healthy"
                ? "SQLite quick check passed"
                : "SQLite quick check failed",
          },
          {
            id: "event-journal",
            status: databaseStatus,
            message: "Append-only journal is available",
          },
          {
            id: "deterministic-model",
            status:
              deterministic?.health.status === "available"
                ? "healthy"
                : "unhealthy",
            message:
              deterministic?.health.detail ?? "Provider is not registered",
          },
        ],
        metadata: {
          persistence: "node:sqlite",
          eventTransport: "sse",
          architecture: "typescript-modular-monolith",
        },
      },
    };
  });

  app.post("/v1/goals", async (request, reply) => {
    const goal = runtime.compiler.create(
      CreateGoalRequestSchema.parse(request.body),
    );
    return reply.status(201).send({ data: goal });
  });

  app.get("/v1/goals", async (request) => {
    const query = GoalQuerySchema.parse(request.query);
    const all = runtime.store
      .listGoals<GoalContract>()
      .filter((goal) => !query.status || goal.status === query.status);
    const cursorIndex = query.cursor
      ? all.findIndex(({ id: goalId }) => goalId === query.cursor)
      : -1;
    if (query.cursor && cursorIndex === -1) {
      throw new KernelError(
        "VALIDATION_ERROR",
        "Goal cursor does not identify a record in this result set",
        400,
        { cursor: query.cursor },
      );
    }
    const start = cursorIndex + 1;
    const data = all.slice(start, start + query.limit);
    const nextCursor =
      start + data.length < all.length ? (data.at(-1)?.id ?? null) : null;
    return page(data, all.length, nextCursor);
  });

  app.get("/v1/goals/:goalId", async (request) => {
    const { goalId } = goalParamsSchema.parse(request.params);
    return { data: runtime.goalDetail(goalId) };
  });

  app.post("/v1/goals/:goalId/compile", async (request) => {
    const { goalId } = goalParamsSchema.parse(request.params);
    const body = CompileGoalRequestSchema.parse(request.body ?? {});
    return { data: await runtime.compiler.compile(goalId, body.force) };
  });

  app.post("/v1/goals/:goalId/run", async (request, reply) => {
    const { goalId } = goalParamsSchema.parse(request.params);
    const body = RunGoalRequestSchema.parse(request.body ?? {});
    const result = runtime.scheduler.start(goalId, {
      dryRun: body.dryRun,
      ...(body.maxConcurrency === undefined
        ? {}
        : { maxConcurrency: body.maxConcurrency }),
    });
    return reply.status(202).send({
      data: {
        goal: result.goal,
        accepted: result.accepted,
        eventStreamPath: `/v1/goals/${goalId}/events`,
      },
    });
  });

  app.post("/v1/goals/:goalId/cancel", async (request) => {
    const { goalId } = goalParamsSchema.parse(request.params);
    const body = z
      .strictObject({ reason: z.string().min(1).max(4000) })
      .parse(request.body);
    return { data: runtime.scheduler.cancel(goalId, body.reason) };
  });

  app.get("/v1/goals/:goalId/events", async (request, reply) => {
    const { goalId } = goalParamsSchema.parse(request.params);
    runtime.store.getGoal(goalId);
    const query = EventCursorQuerySchema.parse(request.query);
    const lastEventId = Number.parseInt(
      String(request.headers["last-event-id"] ?? "0"),
      10,
    );
    const afterSequence = Math.max(
      query.afterSequence,
      Number.isFinite(lastEventId) ? lastEventId : 0,
    );
    if (!String(request.headers.accept ?? "").includes("text/event-stream")) {
      const events = runtime.journal.list(goalId, afterSequence);
      return {
        events,
        lastSequence:
          events.at(-1)?.sequence ?? runtime.store.maxEventSequence(goalId),
      };
    }
    reply.hijack();
    const responseHeaders: Record<string, string> = {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    };
    if (
      request.headers.origin &&
      runtime.config.corsOrigins.includes(request.headers.origin)
    ) {
      responseHeaders["access-control-allow-origin"] = request.headers.origin;
    }
    reply.raw.writeHead(200, responseHeaders);
    reply.raw.write(": connected\n\n");
    const buffered: KernelJournalEvent[] = [];
    let replaying = true;
    const unsubscribe = runtime.bus.subscribe(goalId, (event) => {
      if (replaying) buffered.push(event as KernelJournalEvent);
      else sendSse(reply.raw, event as KernelJournalEvent);
    });
    let lastSent = afterSequence;
    while (true) {
      const replayPage = runtime.journal.list(goalId, lastSent, 1_000);
      for (const event of replayPage) {
        sendSse(reply.raw, event);
        lastSent = event.sequence;
      }
      if (replayPage.length < 1_000) break;
    }
    replaying = false;
    for (const event of buffered.sort(
      (left, right) => left.sequence - right.sequence,
    )) {
      if (event.sequence <= lastSent) continue;
      sendSse(reply.raw, event);
      lastSent = event.sequence;
    }
    const heartbeat = setInterval(
      () => reply.raw.write(": heartbeat\n\n"),
      15_000,
    );
    request.raw.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
    return reply;
  });

  app.get("/v1/goals/:goalId/agents", async (request) => {
    const { goalId } = goalParamsSchema.parse(request.params);
    runtime.store.getGoal(goalId);
    return page(runtime.goalDetail(goalId).agents);
  });

  app.get("/v1/goals/:goalId/tasks", async (request) => {
    const { goalId } = goalParamsSchema.parse(request.params);
    runtime.store.getGoal(goalId);
    return page(runtime.goalDetail(goalId).tasks);
  });

  app.get("/v1/goals/:goalId/artifacts", async (request) => {
    const { goalId } = goalParamsSchema.parse(request.params);
    runtime.store.getGoal(goalId);
    return page(runtime.artifacts.listViews(goalId));
  });

  app.get("/v1/artifacts/:artifactId", async (request) => {
    const { artifactId } = artifactParamsSchema.parse(request.params);
    return { data: runtime.artifacts.getView(artifactId) };
  });

  app.get("/v1/goals/:goalId/workspace", async (request) => {
    const { goalId } = goalParamsSchema.parse(request.params);
    runtime.store.getGoal(goalId);
    const workspace = runtime.store.getWorkspaceByGoal(goalId);
    if (!workspace)
      throw new KernelError(
        "NOT_FOUND",
        `Workspace for goal '${goalId}' was not found`,
        404,
      );
    return { data: workspace };
  });

  app.get("/v1/memory/pages", async (request) => {
    const query = memoryQuerySchema.parse(request.query);
    const items = runtime.memory.list({
      ...(query.type ? { type: query.type } : {}),
      ...(query.privacyClassification
        ? { privacyClassification: query.privacyClassification }
        : {}),
      ...(query.query ? { query: query.query } : {}),
      limit: query.limit,
    });
    return page(items);
  });

  app.get("/v1/memory/pages/:encodedAddress", async (request) => {
    const { encodedAddress } = addressParamsSchema.parse(request.params);
    const query = contextViewQuerySchema.parse(request.query);
    const address = decodeAddress(encodedAddress);
    const resolution = runtime.memory.resolve({ ...query, address, limit: 1 });
    const view = resolution.pages[0];
    if (!view)
      throw new KernelError(
        "POLICY_DENIED",
        `Context access to '${address}' was denied`,
        403,
      );
    return { data: view };
  });

  app.post("/v1/memory/resolve", async (request) => {
    const body = MemoryResolveRequestSchema.parse(request.body);
    return { data: runtime.memory.resolve(body) };
  });

  app.get("/v1/capabilities", async () => page(runtime.capabilities.list()));

  app.get("/v1/approvals", async (request) => {
    const query = approvalQuerySchema.parse(request.query);
    return page(
      runtime.store.listApprovals<ApprovalRequestRecord>({
        ...(query.goalId ? { goalId: query.goalId } : {}),
        ...(query.status ? { status: query.status } : {}),
      }),
    );
  });

  const decideApproval = async (
    request: {
      params: unknown;
      body: unknown;
      headers: Record<string, unknown>;
    },
    outcome: "approved" | "rejected",
  ) => {
    const { approvalId } = approvalParamsSchema.parse(request.params);
    const body = ApprovalDecisionRequestSchema.parse(request.body ?? {});
    const userHeader =
      typeof request.headers["x-aether-user-id"] === "string"
        ? request.headers["x-aether-user-id"]
        : "local.user";
    const decidedBy = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/.test(userHeader)
      ? userHeader
      : "local.user";
    const approval = runtime.policy.decide(
      approvalId,
      outcome,
      decidedBy,
      body.reason ?? null,
    );
    runtime.scheduler.resumeApproval(approval);
    return { data: approval };
  };
  app.post("/v1/approvals/:approvalId/approve", async (request) =>
    decideApproval(request as Parameters<typeof decideApproval>[0], "approved"),
  );
  app.post("/v1/approvals/:approvalId/reject", async (request) =>
    decideApproval(request as Parameters<typeof decideApproval>[0], "rejected"),
  );

  app.get("/v1/models", async () => {
    const providers = await runtime.models.health();
    const models: ModelDescriptor[] = providers.map((provider) => ({
      providerId: provider.id,
      providerName: provider.displayName,
      modelId: provider.model,
      displayName: provider.displayName,
      execution: provider.execution,
      features: [
        ...(provider.capabilities.structuredCompletion
          ? (["structured_completion"] as const)
          : []),
        ...(provider.capabilities.streaming
          ? (["streaming_completion"] as const)
          : []),
        ...(provider.capabilities.tools ? (["tool_completion"] as const) : []),
      ],
      inputCostPerMillionTokensUsd: provider.cost.inputPerMillionTokens,
      outputCostPerMillionTokensUsd: provider.cost.outputPerMillionTokens,
      privacyClassification:
        provider.execution === "local"
          ? "local"
          : provider.retention === "none"
            ? "zero_retention_remote"
            : "retained_remote",
      configured: provider.configured,
      health:
        provider.health.status === "available"
          ? "healthy"
          : provider.health.status === "degraded"
            ? "degraded"
            : "unhealthy",
    }));
    return page(models);
  });

  app.post("/v1/synthesis/dry-run", async (request) => {
    const synthesisRequest = SynthesisRequestSchema.parse(request.body);
    return { data: await runtime.synthesis.run(synthesisRequest) };
  });

  app.post("/v1/demo", async (request, reply) => {
    const body = demoRequestSchema.parse(request.body ?? {});
    const goal = runtime.compiler.create({ intent: DEMO_INTENT });
    await runtime.compiler.compile(goal.id);
    if (body.autoRun) runtime.scheduler.start(goal.id);
    return reply.status(202).send({
      goalId: goal.id,
      status: body.autoRun ? "started" : "compiled",
      links: {
        goal: `/v1/goals/${goal.id}`,
        events: `/v1/goals/${goal.id}/events`,
        workspace: `/v1/goals/${goal.id}/workspace`,
      },
    });
  });

  if ((options.serveStatic ?? true) && existsSync(runtime.config.desktopDist)) {
    await app.register(fastifyStatic, {
      root: runtime.config.desktopDist,
      prefix: "/",
      wildcard: false,
    });
    app.setNotFoundHandler((request, reply) => {
      if (
        !request.url.startsWith("/v1/") &&
        String(request.headers.accept ?? "").includes("text/html")
      ) {
        return reply.sendFile("index.html");
      }
      return reply.status(404).send({
        error: {
          code: "not_found",
          message: "Route not found",
          details: {},
          requestId: safeRequestId(request.id),
        },
      });
    });
  }

  app.addHook("onClose", async () => runtime.shutdown());
  return app;
}

declare module "fastify" {
  interface FastifyInstance {
    aetherRuntime: AetherRuntime;
  }
}
