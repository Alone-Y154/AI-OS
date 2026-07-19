import { z } from "zod";

import {
  ContractMetadataSchema,
  IdSchema,
  IsoTimestampSchema,
} from "./common.js";
import {
  ApprovalPolicySchema,
  PreferredModelPolicySchema,
  PrivacyPolicySchema,
  ResourceBudgetSchema,
} from "./policies.js";

export const GoalStatusValues = [
  "draft",
  "compiled",
  "scheduled",
  "running",
  "awaiting_approval",
  "verifying",
  "completed",
  "failed",
  "cancelled",
] as const;
export const GoalStatusSchema = z.enum(GoalStatusValues);
export type GoalStatus = z.infer<typeof GoalStatusSchema>;

export const GoalConstraintCategoryValues = [
  "scope",
  "security",
  "privacy",
  "time",
  "cost",
  "quality",
  "other",
] as const;
export const GoalConstraintCategorySchema = z.enum(
  GoalConstraintCategoryValues,
);
export type GoalConstraintCategory = z.infer<
  typeof GoalConstraintCategorySchema
>;

export const GoalConstraintSchema = z.strictObject({
  id: IdSchema,
  category: GoalConstraintCategorySchema,
  description: z.string().min(1).max(4000),
  hard: z.boolean(),
});
export type GoalConstraint = z.infer<typeof GoalConstraintSchema>;

export const DesiredOutcomeSchema = z.strictObject({
  id: IdSchema,
  description: z.string().min(1).max(4000),
  required: z.boolean(),
});
export type DesiredOutcome = z.infer<typeof DesiredOutcomeSchema>;

export const CompletionCriterionKindValues = [
  "artifact_exists",
  "event_observed",
  "state_matches",
  "approval_resolved",
  "deterministic_check",
  "manual",
] as const;
export const CompletionCriterionKindSchema = z.enum(
  CompletionCriterionKindValues,
);
export type CompletionCriterionKind = z.infer<
  typeof CompletionCriterionKindSchema
>;

export const CompletionCriterionSchema = z.strictObject({
  id: IdSchema,
  description: z.string().min(1).max(4000),
  kind: CompletionCriterionKindSchema,
  target: z.string().min(1).max(512).nullable(),
  required: z.boolean(),
});
export type CompletionCriterion = z.infer<typeof CompletionCriterionSchema>;

export const GoalContractSchema = z
  .strictObject({
    metadata: ContractMetadataSchema,
    id: IdSchema,
    userIntent: z.string().min(1).max(20_000),
    desiredOutcomes: z.array(DesiredOutcomeSchema).min(1),
    constraints: z.array(GoalConstraintSchema),
    completionCriteria: z.array(CompletionCriterionSchema).min(1),
    approvalPolicy: ApprovalPolicySchema,
    privacyPolicy: PrivacyPolicySchema,
    resourceBudget: ResourceBudgetSchema,
    preferredModelPolicy: PreferredModelPolicySchema,
    status: GoalStatusSchema,
    createdAt: IsoTimestampSchema,
    updatedAt: IsoTimestampSchema,
    completedAt: IsoTimestampSchema.nullable(),
    failureReason: z.string().min(1).max(4000).nullable(),
  })
  .superRefine((goal, context) => {
    if (goal.status === "completed" && goal.completedAt === null) {
      context.addIssue({
        code: "custom",
        path: ["completedAt"],
        message: "A completed goal must include completedAt",
      });
    }
    if (goal.status !== "completed" && goal.completedAt !== null) {
      context.addIssue({
        code: "custom",
        path: ["completedAt"],
        message: "Only a completed goal may include completedAt",
      });
    }
    if (goal.status === "failed" && goal.failureReason === null) {
      context.addIssue({
        code: "custom",
        path: ["failureReason"],
        message: "A failed goal must include failureReason",
      });
    }
  });
export type GoalContract = z.infer<typeof GoalContractSchema>;
