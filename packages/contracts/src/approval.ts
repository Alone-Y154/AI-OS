import { z } from "zod";

import { IdSchema, IsoTimestampSchema, JsonObjectSchema } from "./common.js";
import { ActionClassSchema, RiskClassSchema } from "./policies.js";

export const ApprovalStatusValues = [
  "pending",
  "approved",
  "rejected",
  "expired",
  "cancelled",
] as const;
export const ApprovalStatusSchema = z.enum(ApprovalStatusValues);
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;

export const ApprovalDecisionSchema = z.strictObject({
  outcome: z.enum(["approved", "rejected"]),
  decidedBy: IdSchema,
  reason: z.string().min(1).max(4000).nullable(),
  decidedAt: IsoTimestampSchema,
});
export type ApprovalDecision = z.infer<typeof ApprovalDecisionSchema>;

export const ApprovalRequestSchema = z
  .strictObject({
    id: IdSchema,
    requestedAction: z.string().min(1).max(4000),
    requestingAgentId: IdSchema,
    reason: z.string().min(1).max(4000),
    inputs: JsonObjectSchema,
    expectedEffect: z.string().min(1).max(4000),
    riskClass: RiskClassSchema,
    actionClass: ActionClassSchema,
    reversible: z.boolean(),
    rollbackPlan: z.string().min(1).max(4000).nullable(),
    goalId: IdSchema,
    capabilityId: IdSchema,
    capabilityVersion: z.string().min(1).max(128),
    status: ApprovalStatusSchema,
    decision: ApprovalDecisionSchema.nullable(),
    createdAt: IsoTimestampSchema,
    updatedAt: IsoTimestampSchema,
    expiresAt: IsoTimestampSchema.nullable(),
  })
  .superRefine((request, context) => {
    const isDecided =
      request.status === "approved" || request.status === "rejected";
    if (isDecided !== (request.decision !== null)) {
      context.addIssue({
        code: "custom",
        path: ["decision"],
        message:
          "Approved and rejected requests must contain a matching decision",
      });
    }
    if (
      request.decision !== null &&
      request.decision.outcome !== request.status
    ) {
      context.addIssue({
        code: "custom",
        path: ["decision", "outcome"],
        message: "Decision outcome must match approval status",
      });
    }
    if (request.reversible === false && request.rollbackPlan !== null) {
      context.addIssue({
        code: "custom",
        path: ["rollbackPlan"],
        message: "An irreversible action cannot declare a rollback plan",
      });
    }
  });
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;

export const ApprovalDecisionRequestSchema = z.strictObject({
  reason: z.string().min(1).max(4000).optional(),
});
export type ApprovalDecisionRequest = z.infer<
  typeof ApprovalDecisionRequestSchema
>;
