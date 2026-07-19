import { z } from "zod";

import { AgentProcessSchema } from "./agent.js";
import {
  ApprovalDecisionRequestSchema,
  ApprovalRequestSchema,
} from "./approval.js";
import { ArtifactViewSchema } from "./artifact.js";
import { CapabilityManifestSchema } from "./capability.js";
import {
  HealthStatusSchema,
  IdSchema,
  IsoTimestampSchema,
  JsonObjectSchema,
  PageInfoSchema,
} from "./common.js";
import { EventStreamMessageSchema } from "./events.js";
import { GoalContractSchema, GoalStatusSchema } from "./goal.js";
import {
  ContextPageSchema,
  ContextPageViewSchema,
  MemoryResolveResponseSchema,
} from "./memory.js";
import {
  ApprovalPolicySchema,
  ModelFeatureSchema,
  PreferredModelPolicySchema,
  PrivacyPolicySchema,
  ResourceBudgetSchema,
} from "./policies.js";
import { TaskGraphSchema, TaskNodeSchema } from "./task.js";
import { VerificationResultSchema } from "./verification.js";
import { WorkspaceManifestSchema } from "./workspace.js";

export const ApiErrorCodeValues = [
  "validation_failed",
  "not_found",
  "conflict",
  "invalid_state_transition",
  "permission_denied",
  "approval_required",
  "budget_exceeded",
  "provider_unavailable",
  "cancelled",
  "internal_error",
] as const;
export const ApiErrorCodeSchema = z.enum(ApiErrorCodeValues);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.strictObject({
  code: ApiErrorCodeSchema,
  message: z.string().min(1).max(4000),
  details: JsonObjectSchema,
  requestId: IdSchema,
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const ApiErrorResponseSchema = z.strictObject({ error: ApiErrorSchema });
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export const createDataEnvelopeSchema = <T extends z.ZodType>(schema: T) =>
  z.strictObject({ data: schema });

export const createListEnvelopeSchema = <T extends z.ZodType>(schema: T) =>
  z.strictObject({ data: z.array(schema), page: PageInfoSchema });

const PartialResourceBudgetSchema = ResourceBudgetSchema.partial();

export const CreateGoalRequestSchema = z.strictObject({
  intent: z.string().min(1).max(20_000),
  desiredOutcomes: z.array(z.string().min(1).max(4000)).optional(),
  constraints: z.array(z.string().min(1).max(4000)).optional(),
  completionCriteria: z.array(z.string().min(1).max(4000)).optional(),
  approvalPolicy: ApprovalPolicySchema.optional(),
  privacyPolicy: PrivacyPolicySchema.optional(),
  resourceBudget: PartialResourceBudgetSchema.optional(),
  preferredModelPolicy: PreferredModelPolicySchema.optional(),
});
export type CreateGoalRequest = z.infer<typeof CreateGoalRequestSchema>;

export const CompileGoalRequestSchema = z.strictObject({
  force: z.boolean().default(false),
});
export type CompileGoalRequest = z.infer<typeof CompileGoalRequestSchema>;

export const RunGoalRequestSchema = z.strictObject({
  dryRun: z.boolean().default(false),
  maxConcurrency: z.number().int().positive().max(32).optional(),
});
export type RunGoalRequest = z.infer<typeof RunGoalRequestSchema>;

export const CancelGoalRequestSchema = z.strictObject({
  reason: z.string().min(1).max(4000),
});
export type CancelGoalRequest = z.infer<typeof CancelGoalRequestSchema>;

export const GoalQuerySchema = z.strictObject({
  status: GoalStatusSchema.optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().positive().max(100).default(50),
});
export type GoalQuery = z.infer<typeof GoalQuerySchema>;

export const GoalDetailSchema = z.strictObject({
  goal: GoalContractSchema,
  tasks: z.array(TaskNodeSchema),
  agents: z.array(AgentProcessSchema),
  workspace: WorkspaceManifestSchema.nullable(),
  verification: VerificationResultSchema.nullable(),
  pendingApprovalCount: z.number().int().nonnegative(),
});
export type GoalDetail = z.infer<typeof GoalDetailSchema>;

export const CompileGoalResultSchema = z.strictObject({
  goal: GoalContractSchema,
  taskGraph: TaskGraphSchema,
  agents: z.array(AgentProcessSchema),
  workspace: WorkspaceManifestSchema,
});
export type CompileGoalResult = z.infer<typeof CompileGoalResultSchema>;

export const RunGoalResultSchema = z.strictObject({
  goal: GoalContractSchema,
  accepted: z.boolean(),
  eventStreamPath: z.string().startsWith("/v1/goals/"),
});
export type RunGoalResult = z.infer<typeof RunGoalResultSchema>;

export const GoalResponseSchema = createDataEnvelopeSchema(GoalContractSchema);
export type GoalResponse = z.infer<typeof GoalResponseSchema>;
export const GoalListResponseSchema =
  createListEnvelopeSchema(GoalContractSchema);
export type GoalListResponse = z.infer<typeof GoalListResponseSchema>;
export const GoalDetailResponseSchema =
  createDataEnvelopeSchema(GoalDetailSchema);
export type GoalDetailResponse = z.infer<typeof GoalDetailResponseSchema>;
export const CompileGoalResponseSchema = createDataEnvelopeSchema(
  CompileGoalResultSchema,
);
export type CompileGoalResponse = z.infer<typeof CompileGoalResponseSchema>;
export const RunGoalResponseSchema =
  createDataEnvelopeSchema(RunGoalResultSchema);
export type RunGoalResponse = z.infer<typeof RunGoalResponseSchema>;

export const AgentListResponseSchema =
  createListEnvelopeSchema(AgentProcessSchema);
export type AgentListResponse = z.infer<typeof AgentListResponseSchema>;
export const TaskListResponseSchema = createListEnvelopeSchema(TaskNodeSchema);
export type TaskListResponse = z.infer<typeof TaskListResponseSchema>;
export const ArtifactListResponseSchema =
  createListEnvelopeSchema(ArtifactViewSchema);
export type ArtifactListResponse = z.infer<typeof ArtifactListResponseSchema>;
export const ArtifactResponseSchema =
  createDataEnvelopeSchema(ArtifactViewSchema);
export type ArtifactResponse = z.infer<typeof ArtifactResponseSchema>;
export const WorkspaceResponseSchema = createDataEnvelopeSchema(
  WorkspaceManifestSchema,
);
export type WorkspaceResponse = z.infer<typeof WorkspaceResponseSchema>;
export const ContextPageListResponseSchema =
  createListEnvelopeSchema(ContextPageSchema);
export type ContextPageListResponse = z.infer<
  typeof ContextPageListResponseSchema
>;
export const ContextPageMetadataResponseSchema =
  createDataEnvelopeSchema(ContextPageSchema);
export type ContextPageMetadataResponse = z.infer<
  typeof ContextPageMetadataResponseSchema
>;
export const ContextPageViewResponseSchema = createDataEnvelopeSchema(
  ContextPageViewSchema,
);
export type ContextPageViewResponse = z.infer<
  typeof ContextPageViewResponseSchema
>;
/** Canonical response for GET /v1/memory/pages/{encodedAddress}. */
export const ContextPageResponseSchema = ContextPageViewResponseSchema;
export type ContextPageResponse = ContextPageViewResponse;
export const MemoryResolveApiResponseSchema = createDataEnvelopeSchema(
  MemoryResolveResponseSchema,
);
export type MemoryResolveApiResponse = z.infer<
  typeof MemoryResolveApiResponseSchema
>;
export const CapabilityListResponseSchema = createListEnvelopeSchema(
  CapabilityManifestSchema,
);
export type CapabilityListResponse = z.infer<
  typeof CapabilityListResponseSchema
>;
export const ApprovalListResponseSchema = createListEnvelopeSchema(
  ApprovalRequestSchema,
);
export type ApprovalListResponse = z.infer<typeof ApprovalListResponseSchema>;
export const ApprovalResponseSchema = createDataEnvelopeSchema(
  ApprovalRequestSchema,
);
export type ApprovalResponse = z.infer<typeof ApprovalResponseSchema>;

export const ModelDescriptorSchema = z.strictObject({
  providerId: IdSchema,
  providerName: z.string().min(1).max(256),
  modelId: IdSchema,
  displayName: z.string().min(1).max(256),
  execution: z.enum(["local", "remote"]),
  features: z.array(ModelFeatureSchema),
  inputCostPerMillionTokensUsd: z.number().nonnegative().nullable(),
  outputCostPerMillionTokensUsd: z.number().nonnegative().nullable(),
  privacyClassification: z.enum([
    "local",
    "zero_retention_remote",
    "retained_remote",
  ]),
  configured: z.boolean(),
  health: HealthStatusSchema,
});
export type ModelDescriptor = z.infer<typeof ModelDescriptorSchema>;

export const ModelListResponseSchema = createListEnvelopeSchema(
  ModelDescriptorSchema,
);
export type ModelListResponse = z.infer<typeof ModelListResponseSchema>;

export const SystemHealthSchema = z.strictObject({
  product: z.string().min(1).max(128),
  version: z.string().min(1).max(128),
  status: HealthStatusSchema,
  timestamp: IsoTimestampSchema,
  uptimeSeconds: z.number().nonnegative(),
  components: z.array(
    z.strictObject({
      id: IdSchema,
      status: HealthStatusSchema,
      message: z.string().min(1).max(1000),
    }),
  ),
  metadata: JsonObjectSchema,
});
export type SystemHealth = z.infer<typeof SystemHealthSchema>;

export const SystemHealthResponseSchema =
  createDataEnvelopeSchema(SystemHealthSchema);
export type SystemHealthResponse = z.infer<typeof SystemHealthResponseSchema>;

export const ApprovalRouteParamsSchema = z.strictObject({
  approvalId: IdSchema,
});
export type ApprovalRouteParams = z.infer<typeof ApprovalRouteParamsSchema>;
export const GoalRouteParamsSchema = z.strictObject({ goalId: IdSchema });
export type GoalRouteParams = z.infer<typeof GoalRouteParamsSchema>;

export const ApproveRequestSchema = ApprovalDecisionRequestSchema;
export type ApproveRequest = z.infer<typeof ApproveRequestSchema>;
export const RejectRequestSchema = ApprovalDecisionRequestSchema;
export type RejectRequest = z.infer<typeof RejectRequestSchema>;

export const EventCursorQuerySchema = z.strictObject({
  afterSequence: z.coerce.number().int().nonnegative().default(0),
});
export type EventCursorQuery = z.infer<typeof EventCursorQuerySchema>;

export const EventBatchSchema = z.strictObject({
  events: z.array(EventStreamMessageSchema),
  lastSequence: z.number().int().nonnegative(),
});
export type EventBatch = z.infer<typeof EventBatchSchema>;
