import { z } from "zod";

import { AgentProcessSchema } from "./agent.js";
import { GoalDetailSchema, ModelDescriptorSchema } from "./api.js";
import { ApprovalRequestSchema } from "./approval.js";
import { ArtifactViewSchema } from "./artifact.js";
import { CapabilityManifestSchema } from "./capability.js";
import {
  HealthStatusSchema,
  IdSchema,
  IsoTimestampSchema,
  JsonObjectSchema,
  SemanticAddressSchema,
} from "./common.js";
import { JournalEventSchema } from "./events.js";
import { GoalContractSchema } from "./goal.js";
import { ContextPageSchema, ContextPageViewSchema } from "./memory.js";
import { TaskNodeSchema } from "./task.js";
import { WorkspaceManifestSchema } from "./workspace.js";

/**
 * Phase 1 is deliberately a non-authoritative boot proof. This protocol is
 * production-shaped, but its fixed method registry cannot approve or perform
 * effects. Extending the registry is a contract and threat-model change.
 */
export const ALPHA_IPC_PROTOCOL = "aether.alpha.ipc" as const;
export const ALPHA_IPC_VERSION = 1 as const;
export const ALPHA_IPC_MAX_PACKET_BYTES = 65_536 as const;
export const ALPHA_IPC_MAX_IN_FLIGHT = 16 as const;
export const ALPHA_IPC_REQUESTS_PER_MINUTE = 120 as const;

export const AlphaIpcMethodValues = [
  "alpha.hello",
  "system.health",
  "demo.start",
  "goal.create",
  "goal.list",
  "goal.get",
  "goal.detail",
  "goal.compile",
  "goal.run",
  "goal.cancel",
  "event.poll",
  "task.list",
  "agent.list",
  "artifact.list",
  "workspace.get",
  "memory.list",
  "memory.get",
  "capability.list",
  "approval.list",
  "approval.simulateDecision",
  "model.list",
] as const;
export const AlphaIpcMethodSchema = z.enum(AlphaIpcMethodValues);
export type AlphaIpcMethod = z.infer<typeof AlphaIpcMethodSchema>;

export const AlphaHelloParamsSchema = z.strictObject({
  clientName: z.string().min(1).max(64),
  clientVersion: z.string().min(1).max(64),
  supportedVersions: z
    .array(z.number().int().positive().max(2_147_483_647))
    .min(1)
    .max(4),
});

export const AlphaSystemHealthParamsSchema = z.strictObject({});
export const AlphaDemoStartParamsSchema = z.strictObject({});
export const AlphaGoalCreateParamsSchema = z.strictObject({
  intent: z.string().trim().min(1).max(20_000),
});
export const AlphaGoalListParamsSchema = z.strictObject({
  limit: z.number().int().positive().max(50).default(25),
  cursor: IdSchema.optional(),
});
export const AlphaGoalGetParamsSchema = z.strictObject({ goalId: IdSchema });
export const AlphaGoalDetailParamsSchema = AlphaGoalGetParamsSchema;
export const AlphaGoalCompileParamsSchema = AlphaGoalGetParamsSchema;
export const AlphaGoalRunParamsSchema = AlphaGoalGetParamsSchema;
export const AlphaGoalCancelParamsSchema = z.strictObject({
  goalId: IdSchema,
  reason: z.string().trim().min(1).max(1_000),
});
export const AlphaEventPollParamsSchema = z.strictObject({
  goalId: IdSchema,
  afterSequence: z.number().int().nonnegative().default(0),
  limit: z.number().int().positive().max(250).default(100),
});
export const AlphaGoalProjectionParamsSchema = z.strictObject({
  goalId: IdSchema,
});
export const AlphaMemoryListParamsSchema = z.strictObject({
  limit: z.number().int().positive().max(100).default(50),
});
export const AlphaMemoryGetParamsSchema = z.strictObject({
  address: SemanticAddressSchema,
  goalId: IdSchema,
  agentId: IdSchema,
  purpose: z.string().trim().min(1).max(1_000),
});
export const AlphaApprovalListParamsSchema = z.strictObject({
  goalId: IdSchema.optional(),
});
export const AlphaApprovalSimulateDecisionParamsSchema = z.strictObject({
  approvalId: IdSchema,
  outcome: z.enum(["approved", "rejected"]),
  reason: z.string().trim().min(1).max(1_000).optional(),
});

const request = <Method extends AlphaIpcMethod, Params extends z.ZodType>(
  method: Method,
  params: Params,
) =>
  z.strictObject({
    protocol: z.literal(ALPHA_IPC_PROTOCOL),
    version: z.literal(ALPHA_IPC_VERSION),
    requestId: IdSchema,
    method: z.literal(method),
    params,
  });

export const AlphaHelloRequestSchema = request(
  "alpha.hello",
  AlphaHelloParamsSchema,
);
export const AlphaSystemHealthRequestSchema = request(
  "system.health",
  AlphaSystemHealthParamsSchema,
);
export const AlphaDemoStartRequestSchema = request(
  "demo.start",
  AlphaDemoStartParamsSchema,
);
export const AlphaGoalCreateRequestSchema = request(
  "goal.create",
  AlphaGoalCreateParamsSchema,
);
export const AlphaGoalListRequestSchema = request(
  "goal.list",
  AlphaGoalListParamsSchema,
);
export const AlphaGoalGetRequestSchema = request(
  "goal.get",
  AlphaGoalGetParamsSchema,
);
export const AlphaGoalDetailRequestSchema = request(
  "goal.detail",
  AlphaGoalDetailParamsSchema,
);
export const AlphaGoalCompileRequestSchema = request(
  "goal.compile",
  AlphaGoalCompileParamsSchema,
);
export const AlphaGoalRunRequestSchema = request(
  "goal.run",
  AlphaGoalRunParamsSchema,
);
export const AlphaGoalCancelRequestSchema = request(
  "goal.cancel",
  AlphaGoalCancelParamsSchema,
);
export const AlphaEventPollRequestSchema = request(
  "event.poll",
  AlphaEventPollParamsSchema,
);
export const AlphaTaskListRequestSchema = request(
  "task.list",
  AlphaGoalProjectionParamsSchema,
);
export const AlphaAgentListRequestSchema = request(
  "agent.list",
  AlphaGoalProjectionParamsSchema,
);
export const AlphaArtifactListRequestSchema = request(
  "artifact.list",
  AlphaGoalProjectionParamsSchema,
);
export const AlphaWorkspaceGetRequestSchema = request(
  "workspace.get",
  AlphaGoalProjectionParamsSchema,
);
export const AlphaMemoryListRequestSchema = request(
  "memory.list",
  AlphaMemoryListParamsSchema,
);
export const AlphaMemoryGetRequestSchema = request(
  "memory.get",
  AlphaMemoryGetParamsSchema,
);
export const AlphaCapabilityListRequestSchema = request(
  "capability.list",
  z.strictObject({}),
);
export const AlphaApprovalListRequestSchema = request(
  "approval.list",
  AlphaApprovalListParamsSchema,
);
export const AlphaApprovalSimulateDecisionRequestSchema = request(
  "approval.simulateDecision",
  AlphaApprovalSimulateDecisionParamsSchema,
);
export const AlphaModelListRequestSchema = request(
  "model.list",
  z.strictObject({}),
);

export const AlphaIpcRequestSchema = z.discriminatedUnion("method", [
  AlphaHelloRequestSchema,
  AlphaSystemHealthRequestSchema,
  AlphaDemoStartRequestSchema,
  AlphaGoalCreateRequestSchema,
  AlphaGoalListRequestSchema,
  AlphaGoalGetRequestSchema,
  AlphaGoalDetailRequestSchema,
  AlphaGoalCompileRequestSchema,
  AlphaGoalRunRequestSchema,
  AlphaGoalCancelRequestSchema,
  AlphaEventPollRequestSchema,
  AlphaTaskListRequestSchema,
  AlphaAgentListRequestSchema,
  AlphaArtifactListRequestSchema,
  AlphaWorkspaceGetRequestSchema,
  AlphaMemoryListRequestSchema,
  AlphaMemoryGetRequestSchema,
  AlphaCapabilityListRequestSchema,
  AlphaApprovalListRequestSchema,
  AlphaApprovalSimulateDecisionRequestSchema,
  AlphaModelListRequestSchema,
]);
export type AlphaIpcRequest = z.infer<typeof AlphaIpcRequestSchema>;

export const AlphaHelloResultSchema = z.strictObject({
  selectedVersion: z.literal(ALPHA_IPC_VERSION),
  serverName: z.literal("aetherd"),
  serverVersion: z.string().min(1).max(64),
  mode: z.literal("phase1-alpha-non-authoritative"),
  transport: z.literal("unix-seqpacket"),
  methods: z.array(AlphaIpcMethodSchema).min(1),
});
export type AlphaHelloResult = z.infer<typeof AlphaHelloResultSchema>;

export const AlphaSystemHealthResultSchema = z.strictObject({
  product: z.string().min(1).max(128),
  version: z.string().min(1).max(64),
  status: HealthStatusSchema,
  timestamp: IsoTimestampSchema,
  uptimeSeconds: z.number().nonnegative(),
  components: z.array(
    z.strictObject({
      id: IdSchema,
      status: HealthStatusSchema,
      message: z.string().min(1).max(1_000),
    }),
  ),
  metadata: z.strictObject({
    authority: z.literal("none"),
    effects: z.literal("disabled"),
    persistence: z.literal("sqlite"),
    eventTransport: z.literal("poll"),
    architecture: z.literal("typescript-modular-monolith"),
  }),
});
export type AlphaSystemHealthResult = z.infer<
  typeof AlphaSystemHealthResultSchema
>;

export const AlphaDemoStartResultSchema = z.strictObject({
  goalId: IdSchema,
  status: z.literal("started"),
  authority: z.literal("none"),
  effects: z.literal("disabled"),
});
export type AlphaDemoStartResult = z.infer<typeof AlphaDemoStartResultSchema>;

export const AlphaGoalCreateResultSchema = z.strictObject({
  goal: GoalContractSchema,
});
export type AlphaGoalCreateResult = z.infer<typeof AlphaGoalCreateResultSchema>;

export const AlphaGoalListResultSchema = z.strictObject({
  goals: z.array(GoalContractSchema),
  nextCursor: IdSchema.nullable(),
  total: z.number().int().nonnegative(),
});
export type AlphaGoalListResult = z.infer<typeof AlphaGoalListResultSchema>;

export const AlphaGoalGetResultSchema = z.strictObject({
  goal: GoalContractSchema,
});
export type AlphaGoalGetResult = z.infer<typeof AlphaGoalGetResultSchema>;

export const AlphaGoalDetailResultSchema = z.strictObject({
  detail: GoalDetailSchema,
});
export type AlphaGoalDetailResult = z.infer<typeof AlphaGoalDetailResultSchema>;

export const AlphaGoalCompileResultSchema = z.strictObject({
  goal: GoalContractSchema,
});
export type AlphaGoalCompileResult = z.infer<
  typeof AlphaGoalCompileResultSchema
>;

export const AlphaGoalRunResultSchema = z.strictObject({
  goal: GoalContractSchema,
  accepted: z.boolean(),
  dryRun: z.literal(true),
  effects: z.literal("disabled"),
});
export type AlphaGoalRunResult = z.infer<typeof AlphaGoalRunResultSchema>;

export const AlphaGoalCancelResultSchema = z.strictObject({
  goal: GoalContractSchema,
});
export type AlphaGoalCancelResult = z.infer<typeof AlphaGoalCancelResultSchema>;

export const AlphaEventPollResultSchema = z.strictObject({
  events: z.array(JournalEventSchema),
  lastSequence: z.number().int().nonnegative(),
});
export type AlphaEventPollResult = z.infer<typeof AlphaEventPollResultSchema>;

export const AlphaTaskListResultSchema = z.strictObject({
  tasks: z.array(TaskNodeSchema),
});
export type AlphaTaskListResult = z.infer<typeof AlphaTaskListResultSchema>;

export const AlphaAgentListResultSchema = z.strictObject({
  agents: z.array(AgentProcessSchema),
});
export type AlphaAgentListResult = z.infer<typeof AlphaAgentListResultSchema>;

export const AlphaArtifactListResultSchema = z.strictObject({
  artifacts: z.array(ArtifactViewSchema),
});
export type AlphaArtifactListResult = z.infer<
  typeof AlphaArtifactListResultSchema
>;

export const AlphaWorkspaceGetResultSchema = z.strictObject({
  workspace: WorkspaceManifestSchema.nullable(),
});
export type AlphaWorkspaceGetResult = z.infer<
  typeof AlphaWorkspaceGetResultSchema
>;

export const AlphaMemoryListResultSchema = z.strictObject({
  pages: z.array(ContextPageSchema),
});
export type AlphaMemoryListResult = z.infer<typeof AlphaMemoryListResultSchema>;

export const AlphaMemoryGetResultSchema = z.strictObject({
  page: ContextPageViewSchema,
});
export type AlphaMemoryGetResult = z.infer<typeof AlphaMemoryGetResultSchema>;

export const AlphaCapabilityListResultSchema = z.strictObject({
  capabilities: z.array(CapabilityManifestSchema),
});
export type AlphaCapabilityListResult = z.infer<
  typeof AlphaCapabilityListResultSchema
>;

export const AlphaApprovalListResultSchema = z.strictObject({
  approvals: z.array(ApprovalRequestSchema),
});
export type AlphaApprovalListResult = z.infer<
  typeof AlphaApprovalListResultSchema
>;

export const AlphaApprovalSimulateDecisionResultSchema = z.strictObject({
  approval: ApprovalRequestSchema,
  simulated: z.literal(true),
  externalSideEffectPerformed: z.literal(false),
});
export type AlphaApprovalSimulateDecisionResult = z.infer<
  typeof AlphaApprovalSimulateDecisionResultSchema
>;

export const AlphaModelListResultSchema = z.strictObject({
  models: z.array(ModelDescriptorSchema),
});
export type AlphaModelListResult = z.infer<typeof AlphaModelListResultSchema>;

export const AlphaIpcErrorCodeValues = [
  "invalid_request",
  "unsupported_version",
  "method_not_allowed",
  "not_found",
  "conflict",
  "quota_exceeded",
  "alpha_non_authoritative",
  "internal_error",
] as const;
export const AlphaIpcErrorCodeSchema = z.enum(AlphaIpcErrorCodeValues);
export type AlphaIpcErrorCode = z.infer<typeof AlphaIpcErrorCodeSchema>;

export const AlphaIpcErrorSchema = z.strictObject({
  code: AlphaIpcErrorCodeSchema,
  message: z.string().min(1).max(1_000),
  details: JsonObjectSchema,
});
export type AlphaIpcError = z.infer<typeof AlphaIpcErrorSchema>;

export const AlphaIpcSuccessResponseSchema = z.strictObject({
  protocol: z.literal(ALPHA_IPC_PROTOCOL),
  version: z.literal(ALPHA_IPC_VERSION),
  requestId: IdSchema,
  ok: z.literal(true),
  result: z.json(),
});
export type AlphaIpcSuccessResponse = z.infer<
  typeof AlphaIpcSuccessResponseSchema
>;

export const AlphaIpcFailureResponseSchema = z.strictObject({
  protocol: z.literal(ALPHA_IPC_PROTOCOL),
  version: z.literal(ALPHA_IPC_VERSION),
  requestId: IdSchema,
  ok: z.literal(false),
  error: AlphaIpcErrorSchema,
});
export type AlphaIpcFailureResponse = z.infer<
  typeof AlphaIpcFailureResponseSchema
>;

export const AlphaIpcResponseSchema = z.discriminatedUnion("ok", [
  AlphaIpcSuccessResponseSchema,
  AlphaIpcFailureResponseSchema,
]);
export type AlphaIpcResponse = z.infer<typeof AlphaIpcResponseSchema>;
