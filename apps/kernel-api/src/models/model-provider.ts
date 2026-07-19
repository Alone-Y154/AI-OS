import { KernelError } from "../errors.js";
import { sleep } from "../util.js";
import { z } from "zod";

export type ModelPrivacy =
  "public" | "internal" | "confidential" | "restricted";

export interface ModelCapabilityMetadata {
  structuredCompletion: boolean;
  streaming: boolean;
  tools: boolean;
  modalities: readonly string[];
  contextWindow?: number;
}

export interface ModelCostMetadata {
  currency: "USD";
  inputPerMillionTokens: number | null;
  outputPerMillionTokens: number | null;
}

export interface ModelProviderMetadata {
  id: string;
  provider: string;
  model: string;
  displayName: string;
  execution: "local" | "remote";
  privacy: ModelPrivacy;
  retention: "none" | "provider_managed";
  retentionAuthorized: boolean;
  configured: boolean;
  capabilities: ModelCapabilityMetadata;
  cost: ModelCostMetadata;
}

export interface ModelRequest {
  operation: string;
  input: string;
  instructions?: string;
  privacyClassification?: ModelPrivacy;
  maxOutputTokens?: number;
  /** Trusted kernel data. Remote adapters serialize only non-restricted values. */
  context?: unknown;
}

export interface ModelToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ToolModelRequest extends ModelRequest {
  tools: readonly ModelToolDefinition[];
}

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ModelResponse {
  id: string;
  provider: string;
  model: string;
  text: string;
  usage: ModelUsage;
  finishReason: "completed" | "tool_call" | "length" | "failed";
  raw?: unknown;
}

const ModelResponseSchema = z.looseObject({
  id: z.string().min(1).max(512),
  provider: z.string().min(1).max(256),
  model: z.string().min(1).max(512),
  text: z.string().max(2_000_000),
  usage: z.strictObject({
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
  }),
  finishReason: z.enum(["completed", "tool_call", "length", "failed"]),
  raw: z.unknown().optional(),
});

export function validateModelResponse(
  value: unknown,
  expectedProvider: ModelProviderMetadata,
): ModelResponse {
  const parsed = ModelResponseSchema.safeParse(value);
  if (!parsed.success) {
    throw new KernelError(
      "MODEL_PROVIDER_ERROR",
      "Model provider returned an invalid response envelope",
      502,
      {
        issues: parsed.error.issues,
      },
    );
  }
  if (
    parsed.data.provider !== expectedProvider.provider ||
    parsed.data.model !== expectedProvider.model
  ) {
    throw new KernelError(
      "MODEL_PROVIDER_ERROR",
      "Model response identity does not match the selected provider",
      502,
      {
        expectedProvider: expectedProvider.provider,
        actualProvider: parsed.data.provider,
        expectedModel: expectedProvider.model,
        actualModel: parsed.data.model,
      },
    );
  }
  return parsed.data as ModelResponse;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolModelResponse extends ModelResponse {
  toolCalls: ToolCall[];
}

export interface ModelHealth {
  status: "available" | "unavailable" | "degraded";
  checkedAt: string;
  detail: string;
}

export interface RuntimeSchema<T> {
  safeParse(
    value: unknown,
  ):
    { success: true; data: T } | { success: false; error: { issues: unknown } };
}

export interface ModelProvider {
  readonly metadata: ModelProviderMetadata;
  complete(request: ModelRequest): Promise<ModelResponse>;
  structuredComplete<T>(
    request: ModelRequest,
    schema: RuntimeSchema<T>,
  ): Promise<T>;
  stream(request: ModelRequest): AsyncIterable<string>;
  completeWithTools(request: ToolModelRequest): Promise<ToolModelResponse>;
  healthCheck(): Promise<ModelHealth>;
}

type DeterministicHandler = (request: ModelRequest) => unknown;

const builtInHandlers: Record<string, DeterministicHandler> = {
  "goal.compile": (request) => request.context,
  "task.coordinate": () =>
    "Execute a dependency-safe launch plan with a coordinator and five least-privilege child agents. Keep context goal-scoped, run independent synthesis concurrently, and stop at the external-publication gate.",
  "task.privacy-research": () => `## Privacy-first launch principles

- Local-first data ownership with explicit export and deletion controls.
- Encryption in transit and at rest, with no training on private notes.
- Transparent permissions, provenance, and a narrow telemetry budget.
- Trust should be demonstrated through verifiable product behavior, not slogans.`,
  "task.product-brief": () => `# Product brief: Haven

Haven is a privacy-first personal knowledge workspace for people who want useful recall without surrendering their private thinking.

## Promise

Capture, connect, and retrieve notes locally. Remote intelligence is opt-in, scoped, and visibly disclosed.

## Initial audience

Privacy-conscious researchers, founders, writers, and independent professionals.

## Launch outcome

Validate trust and daily usefulness through a small invite cohort before any public announcement.

## Success measures

- 60% of invited users complete import and first retrieval.
- 40% weekly retained use after four weeks.
- Zero private content transmitted without an explicit, inspectable grant.`,
  "task.implementation-outline": () => `# Implementation outline

1. Local encrypted note store with versioned migrations and export.
2. Deterministic indexing plus replaceable on-device embedding interface.
3. Permission broker for any remote inference or external connector.
4. Provenance-aware retrieval with per-page privacy classification.
5. Signed desktop releases, reproducible security checks, and rollback.
6. Invite-only preview, feedback capture, and a documented incident path.`,
  "task.workspace": () =>
    "Compose the trusted project workspace from persisted goal, task, agent, memory, artifact, approval, and verification bindings.",
  "task.publication": () =>
    "Prepare publication inputs only. Do not perform an external write until the policy kernel records an explicit approval.",
  "synthesis.plan": (request) => request.context,
};

export class DeterministicModelProvider implements ModelProvider {
  readonly metadata: ModelProviderMetadata = {
    id: "deterministic.default",
    provider: "deterministic",
    model: "aether-deterministic-v1",
    displayName: "Deterministic offline provider",
    execution: "local",
    privacy: "restricted",
    retention: "none",
    retentionAuthorized: true,
    configured: true,
    capabilities: {
      structuredCompletion: true,
      streaming: true,
      tools: true,
      modalities: ["text"],
    },
    cost: {
      currency: "USD",
      inputPerMillionTokens: 0,
      outputPerMillionTokens: 0,
    },
  };

  constructor(
    private readonly latencyMs = 2,
    private readonly handlers: Record<string, DeterministicHandler> = {},
  ) {}

  private evaluate(request: ModelRequest): unknown {
    const handler =
      this.handlers[request.operation] ?? builtInHandlers[request.operation];
    if (handler) return handler(request);
    return `Deterministic result for ${request.operation}: ${request.input}`;
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    await sleep(this.latencyMs);
    const result = this.evaluate(request);
    const text = typeof result === "string" ? result : JSON.stringify(result);
    return {
      id: `deterministic-${request.operation}`,
      provider: this.metadata.provider,
      model: this.metadata.model,
      text,
      usage: {
        inputTokens: Math.ceil(request.input.length / 4),
        outputTokens: Math.ceil(text.length / 4),
      },
      finishReason: "completed",
    };
  }

  async structuredComplete<T>(
    request: ModelRequest,
    schema: RuntimeSchema<T>,
  ): Promise<T> {
    await sleep(this.latencyMs);
    const result = this.evaluate(request);
    const parsed = schema.safeParse(result);
    if (!parsed.success) {
      throw new KernelError(
        "MODEL_PROVIDER_ERROR",
        "Deterministic provider produced invalid structured output",
        502,
        {
          operation: request.operation,
          issues: parsed.error.issues,
        },
      );
    }
    return parsed.data;
  }

  async *stream(request: ModelRequest): AsyncIterable<string> {
    const response = await this.complete(request);
    const chunks = response.text.match(/.{1,48}(?:\s|$)/g) ?? [response.text];
    for (const chunk of chunks) {
      yield chunk;
      await sleep(this.latencyMs);
    }
  }

  async completeWithTools(
    request: ToolModelRequest,
  ): Promise<ToolModelResponse> {
    const response = await this.complete(request);
    return { ...response, toolCalls: [] };
  }

  async healthCheck(): Promise<ModelHealth> {
    return {
      status: "available",
      checkedAt: new Date().toISOString(),
      detail: "Offline provider is ready",
    };
  }
}
