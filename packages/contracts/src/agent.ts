import { z } from "zod";

import {
  IdSchema,
  IsoTimestampSchema,
  JsonObjectSchema,
  JsonSchemaDocumentSchema,
} from "./common.js";
import { CapabilityGrantSchema } from "./capability.js";
import { ContextAllocationSchema } from "./memory.js";
import { ModelFeatureSchema, ResourceBudgetSchema } from "./policies.js";
import {
  TaskOutputContractSchema,
  VerificationContractSchema,
} from "./task.js";

export const AgentStateValues = [
  "created",
  "waiting",
  "ready",
  "running",
  "blocked",
  "awaiting_approval",
  "verifying",
  "completed",
  "failed",
  "cancelled",
] as const;
export const AgentStateSchema = z.enum(AgentStateValues);
export type AgentState = z.infer<typeof AgentStateSchema>;

export const ModelProfileSchema = z.strictObject({
  providerId: IdSchema,
  modelId: IdSchema,
  execution: z.enum(["local", "remote"]),
  features: z.array(ModelFeatureSchema),
  structuredOutputSchema: JsonSchemaDocumentSchema.nullable(),
});
export type ModelProfile = z.infer<typeof ModelProfileSchema>;

export const AgentCheckpointSchema = z.strictObject({
  sequence: z.number().int().nonnegative(),
  summary: z.string().min(1).max(8000),
  state: JsonObjectSchema,
  createdAt: IsoTimestampSchema,
});
export type AgentCheckpoint = z.infer<typeof AgentCheckpointSchema>;

export const AgentProcessSchema = z.strictObject({
  id: IdSchema,
  parentGoalId: IdSchema,
  parentAgentId: IdSchema.nullable(),
  role: z.string().min(1).max(256),
  objective: z.string().min(1).max(8000),
  assignedTaskId: IdSchema,
  modelProfile: ModelProfileSchema,
  contextAllocation: ContextAllocationSchema,
  capabilityGrants: z.array(CapabilityGrantSchema),
  resourceBudget: ResourceBudgetSchema,
  state: AgentStateSchema,
  checkpoint: AgentCheckpointSchema.nullable(),
  outputContract: TaskOutputContractSchema,
  verificationContract: VerificationContractSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  startedAt: IsoTimestampSchema.nullable(),
  completedAt: IsoTimestampSchema.nullable(),
  failureReason: z.string().min(1).max(4000).nullable(),
});
export type AgentProcess = z.infer<typeof AgentProcessSchema>;
