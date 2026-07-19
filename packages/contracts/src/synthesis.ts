import { z } from "zod";

import {
  ContentHashSchema,
  IdSchema,
  IsoTimestampSchema,
  JsonObjectSchema,
  JsonSchemaDocumentSchema,
  StorageReferenceSchema,
} from "./common.js";
import { ApprovalPolicySchema } from "./policies.js";
import { VerificationResultSchema } from "./verification.js";

export const SynthesisStatusValues = [
  "requested",
  "planned",
  "workspace_ready",
  "implementing",
  "verifying",
  "ready_for_approval",
  "completed",
  "failed",
  "cancelled",
] as const;
export const SynthesisStatusSchema = z.enum(SynthesisStatusValues);
export type SynthesisStatus = z.infer<typeof SynthesisStatusSchema>;

export const FilesystemScopeSchema = z.strictObject({
  roots: z.array(z.string().min(1).max(1024)),
  readOnly: z.boolean(),
  allowSymlinks: z.boolean(),
});
export type FilesystemScope = z.infer<typeof FilesystemScopeSchema>;

export const NetworkScopeSchema = z.strictObject({
  mode: z.enum(["none", "allowlist"]),
  allowedHosts: z.array(z.string().min(1).max(253)),
  allowedPorts: z.array(z.number().int().positive().max(65_535)),
});
export type NetworkScope = z.infer<typeof NetworkScopeSchema>;

export const RequiredTestSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1).max(256),
  command: z.array(z.string().min(1).max(1024)).min(1),
  timeoutSeconds: z.number().int().positive(),
  required: z.boolean(),
});
export type RequiredTest = z.infer<typeof RequiredTestSchema>;

export const OutputPackageContractSchema = z.strictObject({
  packageId: IdSchema,
  packageType: z.enum([
    "capability",
    "workspace_component",
    "provider",
    "extension",
  ]),
  expectedFiles: z.array(z.string().min(1).max(1024)),
  manifestSchema: JsonSchemaDocumentSchema,
  requireSignature: z.boolean(),
});
export type OutputPackageContract = z.infer<typeof OutputPackageContractSchema>;

export const SynthesisRequestSchema = z.strictObject({
  id: IdSchema,
  parentGoalId: IdSchema,
  requestedByAgentId: IdSchema,
  requestedCapabilityOrInterface: z.string().min(1).max(4000),
  functionalRequirements: z.array(z.string().min(1).max(4000)).min(1),
  securityConstraints: z.array(z.string().min(1).max(4000)).min(1),
  allowedFilesystemScope: FilesystemScopeSchema,
  allowedNetworkScope: NetworkScopeSchema,
  requiredTests: z.array(RequiredTestSchema),
  approvalPolicy: ApprovalPolicySchema,
  outputPackageContract: OutputPackageContractSchema,
  dryRun: z.boolean(),
  status: SynthesisStatusSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type SynthesisRequest = z.infer<typeof SynthesisRequestSchema>;

export const SynthesisPlanStepSchema = z.strictObject({
  id: IdSchema,
  title: z.string().min(1).max(256),
  description: z.string().min(1).max(4000),
  dependencyIds: z.array(IdSchema),
  expectedOutputs: z.array(z.string().min(1).max(1024)),
  requiredCapabilityIds: z.array(IdSchema),
});
export type SynthesisPlanStep = z.infer<typeof SynthesisPlanStepSchema>;

export const SynthesisPlanSchema = z.strictObject({
  id: IdSchema,
  requestId: IdSchema,
  specificationArtifactId: IdSchema,
  steps: z.array(SynthesisPlanStepSchema).min(1),
  riskSummary: z.string().min(1).max(8000),
  createdAt: IsoTimestampSchema,
});
export type SynthesisPlan = z.infer<typeof SynthesisPlanSchema>;

export const SynthesisWorkspaceSchema = z.strictObject({
  id: IdSchema,
  requestId: IdSchema,
  workspaceRef: StorageReferenceSchema,
  isolation: z.enum(["directory", "container", "microvm"]),
  filesystemScope: FilesystemScopeSchema,
  networkScope: NetworkScopeSchema,
  baseRevision: z.string().min(1).max(256).nullable(),
  createdAt: IsoTimestampSchema,
  expiresAt: IsoTimestampSchema,
  destroyedAt: IsoTimestampSchema.nullable(),
});
export type SynthesisWorkspace = z.infer<typeof SynthesisWorkspaceSchema>;

export const InstallablePackageSchema = z.strictObject({
  id: IdSchema,
  requestId: IdSchema,
  name: z.string().min(1).max(256),
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/),
  packageType: z.enum([
    "capability",
    "workspace_component",
    "provider",
    "extension",
  ]),
  manifest: JsonObjectSchema,
  packageRef: StorageReferenceSchema,
  contentHash: ContentHashSchema,
  signature: z.string().min(1).max(16_384).nullable(),
  verificationResultId: IdSchema,
  installationStatus: z.enum([
    "not_installed",
    "awaiting_approval",
    "installed",
    "rolled_back",
  ]),
  rollbackRef: StorageReferenceSchema.nullable(),
  createdAt: IsoTimestampSchema,
});
export type InstallablePackage = z.infer<typeof InstallablePackageSchema>;

export const SynthesisResultSchema = z.strictObject({
  id: IdSchema,
  requestId: IdSchema,
  planId: IdSchema,
  workspaceId: IdSchema,
  status: z.enum([
    "dry_run_completed",
    "implementation_completed",
    "failed",
    "cancelled",
  ]),
  implementationTaskArtifactId: IdSchema,
  producedArtifactIds: z.array(IdSchema),
  installablePackage: InstallablePackageSchema.nullable(),
  summary: z.string().min(1).max(8000),
  error: z
    .strictObject({
      code: z.string().min(1).max(128),
      message: z.string().min(1).max(4000),
    })
    .nullable(),
  completedAt: IsoTimestampSchema,
});
export type SynthesisResult = z.infer<typeof SynthesisResultSchema>;

export const SynthesisVerificationSchema = z.strictObject({
  id: IdSchema,
  requestId: IdSchema,
  resultId: IdSchema,
  testResults: z.array(
    z.strictObject({
      testId: IdSchema,
      status: z.enum(["passed", "failed", "skipped"]),
      exitCode: z.number().int().nullable(),
      outputArtifactId: IdSchema.nullable(),
    }),
  ),
  securityFindings: z.array(
    z.strictObject({
      id: IdSchema,
      severity: z.enum(["info", "low", "medium", "high", "critical"]),
      description: z.string().min(1).max(4000),
      resolved: z.boolean(),
    }),
  ),
  packageContractSatisfied: z.boolean(),
  verificationResult: VerificationResultSchema,
  metadata: JsonObjectSchema,
});
export type SynthesisVerification = z.infer<typeof SynthesisVerificationSchema>;
