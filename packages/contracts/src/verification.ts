import { z } from "zod";

import { IdSchema, IsoTimestampSchema, JsonObjectSchema } from "./common.js";

export const VerificationStatusValues = [
  "pending",
  "running",
  "passed",
  "failed",
  "cancelled",
] as const;
export const VerificationStatusSchema = z.enum(VerificationStatusValues);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const VerificationCheckKindValues = [
  "completion_criterion",
  "output_contract",
  "required_artifact",
  "state_consistency",
  "permission_compliance",
  "context_provenance",
  "test_result",
  "approval_requirement",
] as const;
export const VerificationCheckKindSchema = z.enum(VerificationCheckKindValues);
export type VerificationCheckKind = z.infer<typeof VerificationCheckKindSchema>;

export const VerificationCheckSchema = z.strictObject({
  id: IdSchema,
  kind: VerificationCheckKindSchema,
  description: z.string().min(1).max(4000),
  required: z.boolean(),
  status: z.enum(["pending", "passed", "failed", "skipped"]),
  message: z.string().min(1).max(4000).nullable(),
  evidence: JsonObjectSchema,
  checkedAt: IsoTimestampSchema.nullable(),
});
export type VerificationCheck = z.infer<typeof VerificationCheckSchema>;

export const VerifierIdentitySchema = z.strictObject({
  id: IdSchema,
  kind: z.enum(["deterministic", "independent_agent", "human"]),
  modelProviderId: IdSchema.nullable(),
  modelId: IdSchema.nullable(),
});
export type VerifierIdentity = z.infer<typeof VerifierIdentitySchema>;

export const VerificationResultSchema = z
  .strictObject({
    id: IdSchema,
    goalId: IdSchema,
    subjectType: z.enum(["goal", "task", "agent", "artifact", "synthesis"]),
    subjectId: IdSchema,
    status: VerificationStatusSchema,
    checks: z.array(VerificationCheckSchema).min(1),
    verifier: VerifierIdentitySchema,
    summary: z.string().min(1).max(8000),
    metadata: JsonObjectSchema,
    startedAt: IsoTimestampSchema,
    completedAt: IsoTimestampSchema.nullable(),
  })
  .superRefine((result, context) => {
    const terminal =
      result.status === "passed" ||
      result.status === "failed" ||
      result.status === "cancelled";
    if (terminal !== (result.completedAt !== null)) {
      context.addIssue({
        code: "custom",
        path: ["completedAt"],
        message: "Terminal verification results must contain completedAt",
      });
    }
    if (
      result.status === "passed" &&
      result.checks.some((check) => check.required && check.status !== "passed")
    ) {
      context.addIssue({
        code: "custom",
        path: ["checks"],
        message: "A passed result requires every required check to pass",
      });
    }
  });
export type VerificationResult = z.infer<typeof VerificationResultSchema>;
