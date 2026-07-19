import { z } from "zod";

import {
  ContentHashSchema,
  IdSchema,
  IsoTimestampSchema,
  JsonObjectSchema,
  JsonValueSchema,
  StorageReferenceSchema,
} from "./common.js";

export const ArtifactKindValues = [
  "plan",
  "specification",
  "document",
  "code",
  "data",
  "report",
  "workspace_manifest",
  "agent_output",
  "verification_result",
  "software_package",
] as const;
export const ArtifactKindSchema = z.enum(ArtifactKindValues);
export type ArtifactKind = z.infer<typeof ArtifactKindSchema>;

export const ArtifactVerificationStatusValues = [
  "unverified",
  "pending",
  "passed",
  "failed",
] as const;
export const ArtifactVerificationStatusSchema = z.enum(
  ArtifactVerificationStatusValues,
);
export type ArtifactVerificationStatus = z.infer<
  typeof ArtifactVerificationStatusSchema
>;

export const ArtifactProvenanceSchema = z.strictObject({
  sourceType: z.enum(["user", "agent", "system", "import", "synthesis"]),
  sourceIds: z.array(IdSchema),
  modelProviderId: IdSchema.nullable(),
  modelId: IdSchema.nullable(),
  capabilityInvocationIds: z.array(IdSchema),
  contextAddresses: z.array(z.string().min(1).max(512)),
});
export type ArtifactProvenance = z.infer<typeof ArtifactProvenanceSchema>;

export const ArtifactSchema = z.strictObject({
  id: IdSchema,
  parentGoalId: IdSchema,
  producingAgentId: IdSchema.nullable(),
  sourceTaskId: IdSchema.nullable(),
  kind: ArtifactKindSchema,
  name: z.string().min(1).max(256),
  description: z.string().min(1).max(4000),
  version: z.number().int().positive(),
  contentType: z.string().min(1).max(256),
  storageRef: StorageReferenceSchema,
  contentHash: ContentHashSchema,
  sizeBytes: z.number().int().nonnegative(),
  metadata: JsonObjectSchema,
  provenance: ArtifactProvenanceSchema,
  verificationStatus: ArtifactVerificationStatusSchema,
  createdAt: IsoTimestampSchema,
});
export type Artifact = z.infer<typeof ArtifactSchema>;

export const ArtifactContentSchema = z.strictObject({
  artifactId: IdSchema,
  contentType: z.string().min(1).max(256),
  encoding: z.enum(["utf8", "base64", "json"]),
  content: JsonValueSchema,
  truncated: z.boolean(),
});
export type ArtifactContent = z.infer<typeof ArtifactContentSchema>;

export const ArtifactViewSchema = z
  .strictObject({
    artifact: ArtifactSchema,
    content: ArtifactContentSchema,
  })
  .superRefine((view, context) => {
    if (view.content.artifactId !== view.artifact.id) {
      context.addIssue({
        code: "custom",
        path: ["content", "artifactId"],
        message: "Artifact content must belong to the enclosing artifact",
      });
    }
    if (view.content.contentType !== view.artifact.contentType) {
      context.addIssue({
        code: "custom",
        path: ["content", "contentType"],
        message: "Artifact content type must match the artifact metadata",
      });
    }
  });
export type ArtifactView = z.infer<typeof ArtifactViewSchema>;
