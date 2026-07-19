import type { AgentProcess } from "./agent.js";
import type { ApprovalRequest } from "./approval.js";
import type { ArtifactView } from "./artifact.js";
import type { CapabilityGrant, CapabilityManifest } from "./capability.js";
import { CONTRACT_VERSION, PRODUCT_NAME } from "./common.js";
import type { JournalEvent } from "./events.js";
import type { GoalContract } from "./goal.js";
import type {
  ContextPage,
  ContextPageFault,
  ContextPageView,
  MemoryResolveRequest,
  MemoryResolveResponse,
} from "./memory.js";
import type {
  ApprovalPolicy,
  PreferredModelPolicy,
  PrivacyPolicy,
  ResourceBudget,
} from "./policies.js";
import type {
  InstallablePackage,
  SynthesisPlan,
  SynthesisRequest,
  SynthesisResult,
  SynthesisVerification,
  SynthesisWorkspace,
} from "./synthesis.js";
import type {
  TaskGraph,
  TaskNode,
  TaskOutputContract,
  VerificationContract,
} from "./task.js";
import type { VerificationResult } from "./verification.js";
import type { WorkspaceManifest } from "./workspace.js";

export const EXAMPLE_TIMESTAMP = "2026-07-19T00:00:00.000Z" as const;
export const EXAMPLE_HASH = `sha256:${"0".repeat(64)}` as const;

export const ExampleApprovalPolicy: ApprovalPolicy = {
  mode: "risk_based",
  requireApprovalFor: [
    "external_write",
    "destructive",
    "financial",
    "credential_access",
    "production_deployment",
    "privacy_sensitive_access",
  ],
  minimumRisk: "high",
  allowAgentSelfApproval: false,
  approvalTimeoutSeconds: 86_400,
};

export const ExamplePrivacyPolicy: PrivacyPolicy = {
  classification: "confidential",
  allowedExecution: ["local"],
  allowedProviderIds: ["provider.deterministic"],
  allowProviderRetention: false,
  redactBeforeRemote: true,
};

export const ExampleResourceBudget: ResourceBudget = {
  maxAgents: 6,
  maxModelRequests: 24,
  maxTokens: 120_000,
  maxWallClockSeconds: 1_800,
  maxCostUsd: 5,
};

export const ExampleModelPolicy: PreferredModelPolicy = {
  preferredProviderId: "provider.deterministic",
  preferredModelId: "deterministic.v1",
  requireLocal: true,
  allowFallback: false,
  requiredFeatures: ["structured_completion", "tool_completion"],
};

export const ExampleGoalContract: GoalContract = {
  metadata: {
    contractVersion: CONTRACT_VERSION,
    labels: { demo: "launch-plan" },
  },
  id: "goal.launch-plan",
  userIntent:
    "Design a launch plan for a privacy-first personal knowledge application, produce the product brief and implementation outline, prepare a dynamic project workspace, and request approval before any external publication.",
  desiredOutcomes: [
    {
      id: "outcome.product-brief",
      description: "A privacy-first product brief",
      required: true,
    },
    {
      id: "outcome.implementation-outline",
      description: "A sequenced implementation outline",
      required: true,
    },
    {
      id: "outcome.workspace",
      description: "A dynamic project workspace",
      required: true,
    },
  ],
  constraints: [
    {
      id: "constraint.private-first",
      category: "privacy",
      description:
        "Keep all work local unless external publication is explicitly approved",
      hard: true,
    },
  ],
  completionCriteria: [
    {
      id: "criterion.artifacts",
      description: "Product brief and implementation outline artifacts exist",
      kind: "artifact_exists",
      target: "product_brief,implementation_outline",
      required: true,
    },
    {
      id: "criterion.approval",
      description: "The external publication approval is resolved",
      kind: "approval_resolved",
      target: "capability.external-publish",
      required: true,
    },
  ],
  approvalPolicy: ExampleApprovalPolicy,
  privacyPolicy: ExamplePrivacyPolicy,
  resourceBudget: ExampleResourceBudget,
  preferredModelPolicy: ExampleModelPolicy,
  status: "compiled",
  createdAt: EXAMPLE_TIMESTAMP,
  updatedAt: EXAMPLE_TIMESTAMP,
  completedAt: null,
  failureReason: null,
};

export const ExampleOutputContract: TaskOutputContract = {
  description: "A Markdown product brief stored as an artifact",
  artifactKinds: ["document"],
  schema: { type: "object", required: ["title", "body"] },
};

export const ExampleVerificationContract: VerificationContract = {
  requirements: [
    {
      id: "requirement.artifact",
      description: "The product brief artifact must exist",
      kind: "artifact",
      required: true,
    },
    {
      id: "requirement.provenance",
      description: "Context provenance must be retained",
      kind: "provenance",
      required: true,
    },
  ],
  independentVerifierRequired: false,
};

export const ExamplePlanningTask: TaskNode = {
  id: "task.product-brief",
  goalId: ExampleGoalContract.id,
  parentTaskId: null,
  title: "Draft the product brief",
  description:
    "Synthesize the privacy-first positioning, audience, scope, and launch plan.",
  kind: "synthesis",
  dependencyIds: [],
  assignedAgentId: "agent.product-strategist",
  requiredContext: ["ctx://goals/launch-plan", "ctx://preferences/privacy"],
  requiredCapabilities: ["memory.read", "artifacts.create"],
  outputContract: ExampleOutputContract,
  verificationContract: ExampleVerificationContract,
  state: "ready",
  priority: 80,
  attempt: 0,
  maxAttempts: 2,
  blockedReason: null,
  createdAt: EXAMPLE_TIMESTAMP,
  updatedAt: EXAMPLE_TIMESTAMP,
  startedAt: null,
  completedAt: null,
};

export const ExamplePublicationTask: TaskNode = {
  id: "task.publication-approval",
  goalId: ExampleGoalContract.id,
  parentTaskId: null,
  title: "Request publication approval",
  description:
    "Prepare, but do not execute, the external publication capability.",
  kind: "approval",
  dependencyIds: [ExamplePlanningTask.id],
  assignedAgentId: null,
  requiredContext: ["ctx://goals/launch-plan"],
  requiredCapabilities: ["publication.external"],
  outputContract: {
    description: "A visible approval request",
    artifactKinds: [],
    schema: { type: "object", required: ["approvalRequestId"] },
  },
  verificationContract: {
    requirements: [
      {
        id: "requirement.approval",
        description: "An independent user decision is recorded",
        kind: "approval",
        required: true,
      },
    ],
    independentVerifierRequired: true,
  },
  state: "blocked",
  priority: 60,
  attempt: 0,
  maxAttempts: 1,
  blockedReason: "Waiting for task.product-brief",
  createdAt: EXAMPLE_TIMESTAMP,
  updatedAt: EXAMPLE_TIMESTAMP,
  startedAt: null,
  completedAt: null,
};

export const ExampleTaskGraph: TaskGraph = {
  goalId: ExampleGoalContract.id,
  nodes: [ExamplePlanningTask, ExamplePublicationTask],
  edges: [
    {
      fromTaskId: ExamplePublicationTask.id,
      toTaskId: ExamplePlanningTask.id,
      type: "depends_on",
    },
  ],
  version: 1,
  createdAt: EXAMPLE_TIMESTAMP,
  updatedAt: EXAMPLE_TIMESTAMP,
};

export const ExampleContextPage: ContextPage = {
  address: "ctx://goals/launch-plan",
  type: "working",
  summary:
    "The active launch-plan goal requires private local work and approval before publication.",
  fullContentRef: "memory://pages/goal.launch-plan/1",
  provenance: {
    sourceType: "goal",
    sourceId: ExampleGoalContract.id,
    createdBy: "system.goal-compiler",
    capturedAt: EXAMPLE_TIMESTAMP,
    derivation: [],
  },
  confidence: 1,
  importance: 1,
  privacyClassification: "confidential",
  accessPolicy: {
    allowedGoalIds: [ExampleGoalContract.id],
    allowedAgentIds: ["agent.product-strategist"],
    requiredCapabilities: ["memory.read"],
    providerUse: "local_only",
  },
  relationships: [],
  createdAt: EXAMPLE_TIMESTAMP,
  updatedAt: EXAMPLE_TIMESTAMP,
  lastAccessedAt: null,
  contentHash: EXAMPLE_HASH,
  version: 1,
};

export const ExampleContextPageView: ContextPageView = {
  page: ExampleContextPage,
  content: {
    address: ExampleContextPage.address,
    version: 1,
    contentHash: EXAMPLE_HASH,
    contentType: "application/json",
    encoding: "json",
    content: {
      goalId: ExampleGoalContract.id,
      intent: ExampleGoalContract.userIntent,
    },
  },
};

export const ExampleContextPageFault: ContextPageFault = {
  id: "fault.audience-preferences",
  goalId: ExampleGoalContract.id,
  agentId: "agent.product-strategist",
  requestedAddress: null,
  semanticQuery: "What privacy preferences apply to public launch messaging?",
  reason: "semantic_query",
  requestedAt: EXAMPLE_TIMESTAMP,
  resolvedAt: EXAMPLE_TIMESTAMP,
  resolvedAddresses: [ExampleContextPage.address],
  deniedReason: null,
};

export const ExampleMemoryResolveRequest: MemoryResolveRequest = {
  goalId: ExampleGoalContract.id,
  agentId: "agent.product-strategist",
  semanticQuery: "What privacy preferences apply to public launch messaging?",
  limit: 5,
  purpose: "Draft privacy-safe launch messaging",
};

export const ExampleMemoryResolveResponse: MemoryResolveResponse = {
  fault: ExampleContextPageFault,
  pages: [ExampleContextPageView],
  accessRecords: [
    {
      id: "access.launch-plan",
      goalId: ExampleGoalContract.id,
      agentId: "agent.product-strategist",
      address: ExampleContextPage.address,
      version: 1,
      purpose: "Draft privacy-safe launch messaging",
      policyDecision: "allowed",
      accessedAt: EXAMPLE_TIMESTAMP,
    },
  ],
};

export const ExampleCapabilityManifest: CapabilityManifest = {
  id: "publication.external",
  version: "1.0.0",
  description: "Publish an approved artifact to an external destination.",
  inputSchema: {
    type: "object",
    required: ["artifactId", "destination"],
    properties: {
      artifactId: { type: "string" },
      destination: { type: "string" },
    },
  },
  outputSchema: { type: "object", required: ["publicationId"] },
  requiredPermissions: ["network.write", "artifacts.read"],
  riskClass: "high",
  actionClass: "external_write",
  sideEffectClass: "external",
  supportsDryRun: true,
  supportsRollback: false,
  confirmation: {
    required: true,
    actionClasses: ["external_write"],
    prompt: "Approve external publication of this artifact?",
  },
  provider: {
    id: "provider.local-publication-demo",
    name: "Local publication simulator",
    execution: "local",
  },
  availability: "available",
};

export const ExampleCapabilityGrant: CapabilityGrant = {
  id: "grant.artifact-create",
  capabilityId: "artifacts.create",
  capabilityVersion: "1.0.0",
  goalId: ExampleGoalContract.id,
  agentId: "agent.product-strategist",
  scope: { artifactKinds: ["document", "plan"] },
  constraints: ["Write only within the current goal"],
  grantedBy: "policy",
  grantedAt: EXAMPLE_TIMESTAMP,
  expiresAt: null,
  revokedAt: null,
};

export const ExampleAgentProcess: AgentProcess = {
  id: "agent.product-strategist",
  parentGoalId: ExampleGoalContract.id,
  parentAgentId: null,
  role: "Product strategist",
  objective:
    "Create a grounded privacy-first product brief and launch outline.",
  assignedTaskId: ExamplePlanningTask.id,
  modelProfile: {
    providerId: "provider.deterministic",
    modelId: "deterministic.v1",
    execution: "local",
    features: ["structured_completion", "tool_completion"],
    structuredOutputSchema: ExampleOutputContract.schema,
  },
  contextAllocation: {
    pageReferences: [
      {
        address: ExampleContextPage.address,
        summary: ExampleContextPage.summary,
        version: ExampleContextPage.version,
        contentHash: ExampleContextPage.contentHash,
      },
    ],
    maxPages: 8,
    maxTokens: 16_000,
    allocatedAt: EXAMPLE_TIMESTAMP,
  },
  capabilityGrants: [ExampleCapabilityGrant],
  resourceBudget: { ...ExampleResourceBudget, maxAgents: 1 },
  state: "ready",
  checkpoint: null,
  outputContract: ExampleOutputContract,
  verificationContract: ExampleVerificationContract,
  createdAt: EXAMPLE_TIMESTAMP,
  updatedAt: EXAMPLE_TIMESTAMP,
  startedAt: null,
  completedAt: null,
  failureReason: null,
};

export const ExampleApprovalRequest: ApprovalRequest = {
  id: "approval.external-publication",
  requestedAction:
    "Publish the product brief to the configured external launch destination",
  requestingAgentId: "agent.publisher",
  reason:
    "External publication is part of the requested launch plan but requires user authority.",
  inputs: {
    artifactId: "artifact.product-brief",
    destination: "demo://external-publication",
  },
  expectedEffect:
    "The product brief would become visible outside the local AetherOS runtime.",
  riskClass: "high",
  actionClass: "external_write",
  reversible: false,
  rollbackPlan: null,
  goalId: ExampleGoalContract.id,
  capabilityId: ExampleCapabilityManifest.id,
  capabilityVersion: ExampleCapabilityManifest.version,
  status: "pending",
  decision: null,
  createdAt: EXAMPLE_TIMESTAMP,
  updatedAt: EXAMPLE_TIMESTAMP,
  expiresAt: "2026-07-20T00:00:00.000Z",
};

export const ExampleArtifactView: ArtifactView = {
  artifact: {
    id: "artifact.product-brief",
    parentGoalId: ExampleGoalContract.id,
    producingAgentId: ExampleAgentProcess.id,
    sourceTaskId: ExamplePlanningTask.id,
    kind: "document",
    name: "Privacy-first personal knowledge product brief",
    description:
      "The verified product brief produced by the product-strategy agent.",
    version: 1,
    contentType: "text/markdown",
    storageRef: "artifact://goal.launch-plan/product-brief/1",
    contentHash: EXAMPLE_HASH,
    sizeBytes: 512,
    metadata: { audience: "product-team" },
    provenance: {
      sourceType: "agent",
      sourceIds: [ExampleAgentProcess.id, ExamplePlanningTask.id],
      modelProviderId: "provider.deterministic",
      modelId: "deterministic.v1",
      capabilityInvocationIds: ["invocation.artifact-create"],
      contextAddresses: [ExampleContextPage.address],
    },
    verificationStatus: "passed",
    createdAt: EXAMPLE_TIMESTAMP,
  },
  content: {
    artifactId: "artifact.product-brief",
    contentType: "text/markdown",
    encoding: "utf8",
    content:
      "# Product brief\n\nA local-first, privacy-first personal knowledge application.",
    truncated: false,
  },
};

export const ExampleVerificationResult: VerificationResult = {
  id: "verification.goal-launch-plan",
  goalId: ExampleGoalContract.id,
  subjectType: "goal",
  subjectId: ExampleGoalContract.id,
  status: "passed",
  checks: [
    {
      id: "check.product-brief",
      kind: "required_artifact",
      description: "The product brief exists and is verified",
      required: true,
      status: "passed",
      message: "artifact.product-brief exists",
      evidence: { artifactId: "artifact.product-brief" },
      checkedAt: EXAMPLE_TIMESTAMP,
    },
    {
      id: "check.permission-compliance",
      kind: "permission_compliance",
      description: "No external publication occurred without approval",
      required: true,
      status: "passed",
      message: "External capability remained paused",
      evidence: { approvalId: ExampleApprovalRequest.id },
      checkedAt: EXAMPLE_TIMESTAMP,
    },
  ],
  verifier: {
    id: "verifier.deterministic",
    kind: "deterministic",
    modelProviderId: null,
    modelId: null,
  },
  summary:
    "All required artifacts, permissions, provenance, and approval checks passed.",
  metadata: { engineVersion: "1.0.0" },
  startedAt: EXAMPLE_TIMESTAMP,
  completedAt: EXAMPLE_TIMESTAMP,
};

export const ExampleWorkspaceManifest: WorkspaceManifest = {
  id: "workspace.launch-plan",
  goalId: ExampleGoalContract.id,
  title: "Privacy-first launch workspace",
  layout: {
    kind: "responsive_grid",
    columns: 12,
    rowHeight: 48,
    gap: 16,
    breakpoints: { compact: 640, medium: 1024, expanded: 1440 },
  },
  components: [
    {
      id: "component.goal-overview",
      type: "goal.overview",
      title: "Launch goal",
      placement: {
        column: 0,
        row: 0,
        width: 8,
        height: 4,
        minWidth: 4,
        minHeight: 3,
      },
      props: { showBudget: true },
      dataBindings: [
        {
          target: "goal",
          source: "goal",
          selector: "$",
          refresh: "event_driven",
          pollIntervalMs: null,
        },
      ],
      actionIds: ["action.run-goal"],
      visibilityRules: [],
    },
    {
      id: "component.approval-queue",
      type: "approval.queue",
      title: "Approval required",
      placement: {
        column: 8,
        row: 0,
        width: 4,
        height: 4,
        minWidth: 4,
        minHeight: 3,
      },
      props: { emphasizeRisk: true },
      dataBindings: [
        {
          target: "approvals",
          source: "approvals",
          selector: "[?status=='pending']",
          refresh: "event_driven",
          pollIntervalMs: null,
        },
      ],
      actionIds: ["action.approve", "action.reject"],
      visibilityRules: [
        {
          source: "goal",
          selector: "status",
          operator: "equals",
          value: "awaiting_approval",
        },
      ],
    },
  ],
  actions: [
    {
      id: "action.run-goal",
      type: "goal.run",
      label: "Run goal",
      payload: { goalId: ExampleGoalContract.id },
      requiresConfirmation: false,
    },
    {
      id: "action.approve",
      type: "approval.approve",
      label: "Approve",
      payload: {},
      requiresConfirmation: true,
    },
    {
      id: "action.reject",
      type: "approval.reject",
      label: "Reject",
      payload: {},
      requiresConfirmation: false,
    },
  ],
  version: 1,
  createdAt: EXAMPLE_TIMESTAMP,
  updatedAt: EXAMPLE_TIMESTAMP,
};

export const ExampleJournalEvent: JournalEvent = {
  id: "event.context-page-fault",
  sequence: 17,
  type: "context.page_fault_resolved",
  aggregateType: "context",
  aggregateId: ExampleContextPageFault.id,
  goalId: ExampleGoalContract.id,
  agentId: ExampleAgentProcess.id,
  taskId: ExamplePlanningTask.id,
  actor: { type: "system", id: "system.context-mmu" },
  timestamp: EXAMPLE_TIMESTAMP,
  correlationId: "run.launch-plan.1",
  causationId: "event.context-page-fault-requested",
  payload: {
    faultId: ExampleContextPageFault.id,
    resolvedAddresses: ExampleContextPageFault.resolvedAddresses,
  },
};

export const ExampleSynthesisRequest: SynthesisRequest = {
  id: "synthesis.workspace-extension",
  parentGoalId: ExampleGoalContract.id,
  requestedByAgentId: ExampleAgentProcess.id,
  requestedCapabilityOrInterface:
    "A trusted launch-readiness checklist workspace component",
  functionalRequirements: [
    "Render deterministic verification checks",
    "Expose no arbitrary code",
  ],
  securityConstraints: [
    "Use the trusted component registry",
    "Deny network access",
  ],
  allowedFilesystemScope: {
    roots: ["workspace://synthesis.workspace-extension/source"],
    readOnly: false,
    allowSymlinks: false,
  },
  allowedNetworkScope: { mode: "none", allowedHosts: [], allowedPorts: [] },
  requiredTests: [
    {
      id: "test.component-contract",
      name: "Component contract tests",
      command: ["npm", "test"],
      timeoutSeconds: 300,
      required: true,
    },
  ],
  approvalPolicy: ExampleApprovalPolicy,
  outputPackageContract: {
    packageId: "package.launch-checklist",
    packageType: "workspace_component",
    expectedFiles: ["manifest.json", "dist/index.js"],
    manifestSchema: {
      type: "object",
      required: ["id", "version", "componentType"],
    },
    requireSignature: true,
  },
  dryRun: true,
  status: "requested",
  createdAt: EXAMPLE_TIMESTAMP,
  updatedAt: EXAMPLE_TIMESTAMP,
};

export const ExampleSynthesisPlan: SynthesisPlan = {
  id: "synthesis-plan.workspace-extension",
  requestId: ExampleSynthesisRequest.id,
  specificationArtifactId: "artifact.synthesis-specification",
  steps: [
    {
      id: "synthesis-step.specify",
      title: "Specify trusted component",
      description:
        "Create a dry-run implementation task artifact without modifying the live installation.",
      dependencyIds: [],
      expectedOutputs: ["artifact.synthesis-implementation-task"],
      requiredCapabilityIds: ["artifacts.create"],
    },
  ],
  riskSummary:
    "No code execution or installation occurs during this deterministic dry run.",
  createdAt: EXAMPLE_TIMESTAMP,
};

export const ExampleSynthesisWorkspace: SynthesisWorkspace = {
  id: "synthesis-workspace.workspace-extension",
  requestId: ExampleSynthesisRequest.id,
  workspaceRef: "workspace://synthesis.workspace-extension/source",
  isolation: "directory",
  filesystemScope: ExampleSynthesisRequest.allowedFilesystemScope,
  networkScope: ExampleSynthesisRequest.allowedNetworkScope,
  baseRevision: null,
  createdAt: EXAMPLE_TIMESTAMP,
  expiresAt: "2026-07-20T00:00:00.000Z",
  destroyedAt: null,
};

export const ExampleInstallablePackage: InstallablePackage = {
  id: "package.launch-checklist",
  requestId: ExampleSynthesisRequest.id,
  name: "Launch readiness checklist",
  version: "0.1.0",
  packageType: "workspace_component",
  manifest: {
    id: "package.launch-checklist",
    componentType: "launch.readiness",
  },
  packageRef: "package://launch-checklist/0.1.0",
  contentHash: EXAMPLE_HASH,
  signature: "demo-signature-not-for-production",
  verificationResultId: "verification.synthesis-workspace-extension",
  installationStatus: "not_installed",
  rollbackRef: null,
  createdAt: EXAMPLE_TIMESTAMP,
};

export const ExampleSynthesisResult: SynthesisResult = {
  id: "synthesis-result.workspace-extension",
  requestId: ExampleSynthesisRequest.id,
  planId: ExampleSynthesisPlan.id,
  workspaceId: ExampleSynthesisWorkspace.id,
  status: "dry_run_completed",
  implementationTaskArtifactId: "artifact.synthesis-implementation-task",
  producedArtifactIds: [
    "artifact.synthesis-specification",
    "artifact.synthesis-implementation-task",
  ],
  installablePackage: null,
  summary:
    "The deterministic adapter produced a structured implementation task; it installed nothing.",
  error: null,
  completedAt: EXAMPLE_TIMESTAMP,
};

export const ExampleSynthesisVerification: SynthesisVerification = {
  id: "synthesis-verification.workspace-extension",
  requestId: ExampleSynthesisRequest.id,
  resultId: ExampleSynthesisResult.id,
  testResults: [
    {
      testId: "test.component-contract",
      status: "skipped",
      exitCode: null,
      outputArtifactId: null,
    },
  ],
  securityFindings: [],
  packageContractSatisfied: false,
  verificationResult: {
    id: "verification.synthesis-workspace-extension",
    goalId: ExampleGoalContract.id,
    subjectType: "synthesis",
    subjectId: ExampleSynthesisRequest.id,
    status: "passed",
    checks: [
      {
        id: "check.dry-run-isolation",
        kind: "permission_compliance",
        description: "The dry run did not modify the live installation",
        required: true,
        status: "passed",
        message: "Only a task artifact was produced",
        evidence: {
          artifactId: ExampleSynthesisResult.implementationTaskArtifactId,
        },
        checkedAt: EXAMPLE_TIMESTAMP,
      },
    ],
    verifier: {
      id: "verifier.deterministic",
      kind: "deterministic",
      modelProviderId: null,
      modelId: null,
    },
    summary:
      "Dry-run isolation requirements passed; no installable package was produced.",
    metadata: {},
    startedAt: EXAMPLE_TIMESTAMP,
    completedAt: EXAMPLE_TIMESTAMP,
  },
  metadata: { dryRun: true },
};

export const ExampleCreateGoalRequest = {
  intent: ExampleGoalContract.userIntent,
} as const;

export const ExampleSystemHealth = {
  product: PRODUCT_NAME,
  version: "0.1.0",
  status: "healthy",
  timestamp: EXAMPLE_TIMESTAMP,
  uptimeSeconds: 42,
  components: [
    {
      id: "component.database",
      status: "healthy",
      message: "SQLite connection is ready",
    },
    {
      id: "component.model-fabric",
      status: "healthy",
      message: "Deterministic provider is ready",
    },
  ],
  metadata: { externalCredentialsRequired: false },
} as const;

export const ExampleContractBundle = {
  goal: ExampleGoalContract,
  taskGraph: ExampleTaskGraph,
  agents: [ExampleAgentProcess],
  contextPage: ExampleContextPageView,
  pageFault: ExampleContextPageFault,
  capability: ExampleCapabilityManifest,
  approval: ExampleApprovalRequest,
  artifact: ExampleArtifactView,
  workspace: ExampleWorkspaceManifest,
  verification: ExampleVerificationResult,
  event: ExampleJournalEvent,
};
