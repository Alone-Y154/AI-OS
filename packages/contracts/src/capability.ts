import { z } from "zod";

import {
  IdSchema,
  IsoTimestampSchema,
  JsonObjectSchema,
  JsonSchemaDocumentSchema,
} from "./common.js";
import { ActionClassSchema, RiskClassSchema } from "./policies.js";

export const CapabilityAvailabilityValues = [
  "available",
  "degraded",
  "unavailable",
  "disabled",
] as const;
export const CapabilityAvailabilitySchema = z.enum(
  CapabilityAvailabilityValues,
);
export type CapabilityAvailability = z.infer<
  typeof CapabilityAvailabilitySchema
>;

export const SideEffectClassValues = [
  "none",
  "reversible",
  "irreversible",
  "external",
] as const;
export const SideEffectClassSchema = z.enum(SideEffectClassValues);
export type SideEffectClass = z.infer<typeof SideEffectClassSchema>;

export const ConfirmationRequirementSchema = z.strictObject({
  required: z.boolean(),
  actionClasses: z.array(ActionClassSchema),
  prompt: z.string().min(1).max(2000).nullable(),
});
export type ConfirmationRequirement = z.infer<
  typeof ConfirmationRequirementSchema
>;

export const CapabilityProviderSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1).max(256),
  execution: z.enum(["local", "remote"]),
});
export type CapabilityProvider = z.infer<typeof CapabilityProviderSchema>;

export const CapabilityManifestSchema = z.strictObject({
  id: IdSchema,
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
  description: z.string().min(1).max(4000),
  inputSchema: JsonSchemaDocumentSchema,
  outputSchema: JsonSchemaDocumentSchema,
  requiredPermissions: z.array(IdSchema),
  riskClass: RiskClassSchema,
  actionClass: ActionClassSchema,
  sideEffectClass: SideEffectClassSchema,
  supportsDryRun: z.boolean(),
  supportsRollback: z.boolean(),
  confirmation: ConfirmationRequirementSchema,
  provider: CapabilityProviderSchema,
  availability: CapabilityAvailabilitySchema,
});
export type CapabilityManifest = z.infer<typeof CapabilityManifestSchema>;

export const CapabilityGrantSchema = z.strictObject({
  id: IdSchema,
  capabilityId: IdSchema,
  capabilityVersion: z.string().min(1).max(128),
  goalId: IdSchema,
  agentId: IdSchema,
  scope: JsonObjectSchema,
  constraints: z.array(z.string().min(1).max(2000)),
  grantedBy: z.enum(["policy", "user", "system"]),
  grantedAt: IsoTimestampSchema,
  expiresAt: IsoTimestampSchema.nullable(),
  revokedAt: IsoTimestampSchema.nullable(),
});
export type CapabilityGrant = z.infer<typeof CapabilityGrantSchema>;

export const CapabilityInvocationSchema = z.strictObject({
  id: IdSchema,
  grantId: IdSchema,
  capabilityId: IdSchema,
  goalId: IdSchema,
  agentId: IdSchema,
  inputs: JsonObjectSchema,
  dryRun: z.boolean(),
  status: z.enum([
    "requested",
    "awaiting_approval",
    "running",
    "succeeded",
    "failed",
    "denied",
  ]),
  requestedAt: IsoTimestampSchema,
  completedAt: IsoTimestampSchema.nullable(),
  outputs: JsonObjectSchema.nullable(),
  errorCode: z.string().min(1).max(128).nullable(),
});
export type CapabilityInvocation = z.infer<typeof CapabilityInvocationSchema>;
