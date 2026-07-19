import { z } from "zod";

import { IdSchema } from "./common.js";

export const RiskClassValues = ["low", "medium", "high", "critical"] as const;
export const RiskClassSchema = z.enum(RiskClassValues);
export type RiskClass = z.infer<typeof RiskClassSchema>;

export const ActionClassValues = [
  "local_read",
  "local_write_reversible",
  "external_read",
  "external_write",
  "destructive",
  "financial",
  "credential_access",
  "production_deployment",
  "privacy_sensitive_access",
] as const;
export const ActionClassSchema = z.enum(ActionClassValues);
export type ActionClass = z.infer<typeof ActionClassSchema>;

export const PrivacyClassificationValues = [
  "public",
  "internal",
  "confidential",
  "restricted",
] as const;
export const PrivacyClassificationSchema = z.enum(PrivacyClassificationValues);
export type PrivacyClassification = z.infer<typeof PrivacyClassificationSchema>;

export const ApprovalModeValues = [
  "automatic_safe",
  "risk_based",
  "explicit",
] as const;
export const ApprovalModeSchema = z.enum(ApprovalModeValues);
export type ApprovalMode = z.infer<typeof ApprovalModeSchema>;

export const ApprovalPolicySchema = z.strictObject({
  mode: ApprovalModeSchema,
  requireApprovalFor: z.array(ActionClassSchema),
  minimumRisk: RiskClassSchema,
  allowAgentSelfApproval: z.literal(false),
  approvalTimeoutSeconds: z.number().int().positive().max(604_800).nullable(),
});
export type ApprovalPolicy = z.infer<typeof ApprovalPolicySchema>;

export const PrivacyPolicySchema = z.strictObject({
  classification: PrivacyClassificationSchema,
  allowedExecution: z.array(z.enum(["local", "remote"])).min(1),
  allowedProviderIds: z.array(IdSchema),
  allowProviderRetention: z.boolean(),
  redactBeforeRemote: z.boolean(),
});
export type PrivacyPolicy = z.infer<typeof PrivacyPolicySchema>;

export const ResourceBudgetSchema = z.strictObject({
  maxAgents: z.number().int().positive().max(256),
  maxModelRequests: z.number().int().nonnegative(),
  maxTokens: z.number().int().nonnegative(),
  maxWallClockSeconds: z.number().int().positive(),
  maxCostUsd: z.number().nonnegative(),
});
export type ResourceBudget = z.infer<typeof ResourceBudgetSchema>;

export const ModelFeatureValues = [
  "structured_completion",
  "streaming_completion",
  "tool_completion",
  "vision",
  "embeddings",
] as const;
export const ModelFeatureSchema = z.enum(ModelFeatureValues);
export type ModelFeature = z.infer<typeof ModelFeatureSchema>;

export const PreferredModelPolicySchema = z.strictObject({
  preferredProviderId: IdSchema.nullable(),
  preferredModelId: IdSchema.nullable(),
  requireLocal: z.boolean(),
  allowFallback: z.boolean(),
  requiredFeatures: z.array(ModelFeatureSchema),
});
export type PreferredModelPolicy = z.infer<typeof PreferredModelPolicySchema>;
