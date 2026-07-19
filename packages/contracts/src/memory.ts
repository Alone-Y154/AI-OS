import { z } from "zod";

import {
  ContentHashSchema,
  IdSchema,
  IsoTimestampSchema,
  JsonObjectSchema,
  JsonValueSchema,
  SemanticAddressSchema,
  StorageReferenceSchema,
} from "./common.js";
import { PrivacyClassificationSchema } from "./policies.js";

export const ContextPageTypeValues = [
  "working",
  "episodic",
  "semantic",
  "procedural",
  "artifact",
  "identity",
  "preference",
  "system",
  "session",
] as const;
export const ContextPageTypeSchema = z.enum(ContextPageTypeValues);
export type ContextPageType = z.infer<typeof ContextPageTypeSchema>;

export const ContextProvenanceSchema = z.strictObject({
  sourceType: z.enum(["user", "goal", "agent", "artifact", "system", "import"]),
  sourceId: IdSchema,
  createdBy: IdSchema,
  capturedAt: IsoTimestampSchema,
  derivation: z.array(IdSchema),
});
export type ContextProvenance = z.infer<typeof ContextProvenanceSchema>;

export const ContextAccessPolicySchema = z.strictObject({
  allowedGoalIds: z.array(IdSchema),
  allowedAgentIds: z.array(IdSchema),
  requiredCapabilities: z.array(IdSchema),
  providerUse: z.enum(["local_only", "redacted_remote", "remote_allowed"]),
});
export type ContextAccessPolicy = z.infer<typeof ContextAccessPolicySchema>;

export const ContextRelationshipSchema = z.strictObject({
  type: z.enum([
    "parent",
    "child",
    "references",
    "derived_from",
    "supports",
    "contradicts",
  ]),
  targetAddress: SemanticAddressSchema,
  weight: z.number().min(0).max(1),
});
export type ContextRelationship = z.infer<typeof ContextRelationshipSchema>;

export const ContextPageSchema = z.strictObject({
  address: SemanticAddressSchema,
  type: ContextPageTypeSchema,
  summary: z.string().min(1).max(8000),
  fullContentRef: StorageReferenceSchema,
  provenance: ContextProvenanceSchema,
  confidence: z.number().min(0).max(1),
  importance: z.number().min(0).max(1),
  privacyClassification: PrivacyClassificationSchema,
  accessPolicy: ContextAccessPolicySchema,
  relationships: z.array(ContextRelationshipSchema),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  lastAccessedAt: IsoTimestampSchema.nullable(),
  contentHash: ContentHashSchema,
  version: z.number().int().positive(),
});
export type ContextPage = z.infer<typeof ContextPageSchema>;

export const ContextPageContentSchema = z.strictObject({
  address: SemanticAddressSchema,
  version: z.number().int().positive(),
  contentHash: ContentHashSchema,
  contentType: z.string().min(1).max(256),
  encoding: z.enum(["utf8", "base64", "json"]),
  content: JsonValueSchema,
});
export type ContextPageContent = z.infer<typeof ContextPageContentSchema>;

export const ContextPageViewSchema = z
  .strictObject({
    page: ContextPageSchema,
    content: ContextPageContentSchema,
  })
  .superRefine((view, context) => {
    const matchingFields = ["address", "version", "contentHash"] as const;
    for (const field of matchingFields) {
      if (view.content[field] !== view.page[field]) {
        context.addIssue({
          code: "custom",
          path: ["content", field],
          message: `Context content ${field} must match its page metadata`,
        });
      }
    }
  });
export type ContextPageView = z.infer<typeof ContextPageViewSchema>;

export const ContextPageReferenceSchema = z.strictObject({
  address: SemanticAddressSchema,
  summary: z.string().min(1).max(8000),
  version: z.number().int().positive(),
  contentHash: ContentHashSchema,
});
export type ContextPageReference = z.infer<typeof ContextPageReferenceSchema>;

export const ContextAllocationSchema = z.strictObject({
  pageReferences: z.array(ContextPageReferenceSchema),
  maxPages: z.number().int().positive(),
  maxTokens: z.number().int().positive(),
  allocatedAt: IsoTimestampSchema,
});
export type ContextAllocation = z.infer<typeof ContextAllocationSchema>;

export const ContextFaultReasonValues = [
  "address_missing",
  "content_not_loaded",
  "semantic_query",
  "stale_version",
] as const;
export const ContextFaultReasonSchema = z.enum(ContextFaultReasonValues);
export type ContextFaultReason = z.infer<typeof ContextFaultReasonSchema>;

export const ContextPageFaultSchema = z.strictObject({
  id: IdSchema,
  goalId: IdSchema,
  agentId: IdSchema,
  requestedAddress: SemanticAddressSchema.nullable(),
  semanticQuery: z.string().min(1).max(4000).nullable(),
  reason: ContextFaultReasonSchema,
  requestedAt: IsoTimestampSchema,
  resolvedAt: IsoTimestampSchema.nullable(),
  resolvedAddresses: z.array(SemanticAddressSchema),
  deniedReason: z.string().min(1).max(2000).nullable(),
});
export type ContextPageFault = z.infer<typeof ContextPageFaultSchema>;

export const ContextAccessRecordSchema = z.strictObject({
  id: IdSchema,
  goalId: IdSchema,
  agentId: IdSchema,
  address: SemanticAddressSchema,
  version: z.number().int().positive(),
  purpose: z.string().min(1).max(1000),
  policyDecision: z.enum(["allowed", "redacted", "denied"]),
  accessedAt: IsoTimestampSchema,
});
export type ContextAccessRecord = z.infer<typeof ContextAccessRecordSchema>;

export const MemoryResolveRequestSchema = z
  .strictObject({
    goalId: IdSchema,
    agentId: IdSchema,
    address: SemanticAddressSchema.optional(),
    semanticQuery: z.string().min(1).max(4000).optional(),
    filters: z
      .strictObject({
        types: z.array(ContextPageTypeSchema).optional(),
        privacyClassifications: z.array(PrivacyClassificationSchema).optional(),
        minimumConfidence: z.number().min(0).max(1).optional(),
        metadata: JsonObjectSchema.optional(),
      })
      .optional(),
    limit: z.number().int().positive().max(50).default(5),
    purpose: z.string().min(1).max(1000),
  })
  .refine(
    (request) =>
      request.address !== undefined || request.semanticQuery !== undefined,
    {
      message: "Either address or semanticQuery is required",
      path: ["address"],
    },
  );
export type MemoryResolveRequest = z.infer<typeof MemoryResolveRequestSchema>;

export const MemoryResolveResponseSchema = z
  .strictObject({
    fault: ContextPageFaultSchema,
    pages: z.array(ContextPageViewSchema),
    accessRecords: z.array(ContextAccessRecordSchema),
  })
  .superRefine((response, context) => {
    const resolvedAddresses = new Set(response.fault.resolvedAddresses);
    response.pages.forEach((view, pageIndex) => {
      if (!resolvedAddresses.has(view.page.address)) {
        context.addIssue({
          code: "custom",
          path: ["pages", pageIndex, "page", "address"],
          message: "Every returned page must be listed in resolvedAddresses",
        });
      }
    });
    response.accessRecords.forEach((record, recordIndex) => {
      if (
        record.goalId !== response.fault.goalId ||
        record.agentId !== response.fault.agentId
      ) {
        context.addIssue({
          code: "custom",
          path: ["accessRecords", recordIndex],
          message:
            "Access records must belong to the page fault goal and agent",
        });
      }
    });
  });
export type MemoryResolveResponse = z.infer<typeof MemoryResolveResponseSchema>;
