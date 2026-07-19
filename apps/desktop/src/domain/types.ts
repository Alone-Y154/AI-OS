import type {
  AgentProcess as RawAgentProcess,
  ApprovalRequest as RawApprovalRequest,
  ArtifactView as RawArtifactView,
  CapabilityManifest as RawCapabilityManifest,
  ContextPage as RawContextPage,
  ContextPageView as RawContextPageFullView,
  CreateGoalRequest,
  GoalContract as RawGoalContract,
  JournalEvent as RawJournalEvent,
  ModelDescriptor as RawModelDescriptor,
  SystemHealth as RawSystemHealth,
  TaskNode as RawTaskNode,
  VerificationResult as RawVerificationResult,
  WorkspaceManifest as RawWorkspaceManifest,
} from "@aether-os/contracts";

export type {
  CreateGoalRequest,
  RawAgentProcess,
  RawApprovalRequest,
  RawArtifactView,
  RawCapabilityManifest,
  RawContextPage,
  RawContextPageFullView,
  RawGoalContract,
  RawJournalEvent,
  RawModelDescriptor,
  RawSystemHealth,
  RawTaskNode,
  RawVerificationResult,
  RawWorkspaceManifest,
};

/**
 * UI read models are deliberately tolerant adapters around authoritative
 * @aether-os/contracts resources. They are not wire contracts.
 */
export interface GoalView {
  id: string;
  userIntent: string;
  desiredOutcomes: Array<string | { description?: string; required?: boolean }>;
  constraints: Array<string | { description?: string; hard?: boolean }>;
  completionCriteria: Array<
    string | { description?: string; required?: boolean }
  >;
  approvalPolicy?: Record<string, unknown> | string;
  privacyPolicy?: Record<string, unknown> | string;
  resourceBudget?: Record<string, unknown> | string;
  preferredModelPolicy?: Record<string, unknown> | string;
  status: string;
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
}

export interface TaskView {
  id: string;
  goalId: string;
  title: string;
  description?: string;
  state: string;
  dependencyIds: string[];
  assignedAgentId?: string | null;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

export interface ContextAllocationView {
  addresses?: string[];
  pageReferences?: Array<{ address: string; summary?: string }>;
  tokenBudget?: number;
  maxTokens?: number;
  workingSetSize?: number;
  [key: string]: unknown;
}

export interface CapabilityGrantView {
  capability?: string;
  capabilityId?: string;
  scope?: string | string[] | Record<string, unknown>;
  risk?: string;
  [key: string]: unknown;
}

export interface AgentView {
  id: string;
  parentGoalId: string;
  parentAgentId?: string | null;
  role: string;
  objective: string;
  assignedTaskId?: string | null;
  modelProfile?: string | Record<string, unknown>;
  contextAllocation?: ContextAllocationView | string[];
  capabilityGrants?: Array<CapabilityGrantView | string>;
  resourceBudget?: Record<string, unknown>;
  state: string;
  checkpoint?: unknown;
  outputContract?: Record<string, unknown>;
  verificationContract?: Record<string, unknown>;
  createdAt?: string;
  completedAt?: string | null;
  [key: string]: unknown;
}

export interface ContextPageView {
  address: string;
  type: string;
  summary: string;
  provenance?: string | Record<string, unknown>;
  confidence?: number;
  importance?: number;
  privacyClassification?: string;
  createdAt?: string;
  updatedAt?: string;
  lastAccessedAt?: string | null;
  version?: number;
  [key: string]: unknown;
}

export interface ApprovalView {
  id: string;
  goalId?: string;
  agentId?: string;
  requestingAgentId?: string;
  capability?: string;
  capabilityId?: string;
  action?: string;
  requestedAction?: string;
  reason?: string;
  risk?: string;
  riskClass?: string;
  actionClass?: string;
  capabilityVersion?: string;
  status: string;
  requestedAt?: string;
  createdAt?: string;
  resolvedAt?: string | null;
  inputs?: Record<string, unknown>;
  expectedEffect?: string;
  reversible?: boolean;
  rollbackPlan?: string | null;
  [key: string]: unknown;
}

export interface ArtifactView {
  id: string;
  goalId?: string;
  agentId?: string;
  name: string;
  artifactType?: string;
  mimeType?: string;
  uri?: string;
  summary?: string;
  content?: string;
  version?: number;
  verified?: boolean;
  createdAt?: string;
  [key: string]: unknown;
}

export interface ModelView {
  id?: string;
  name: string;
  provider?: string;
  policy?: string;
  status?: string;
  [key: string]: unknown;
}

export interface CapabilityView {
  id?: string;
  name: string;
  description?: string;
  risk?: string;
  approvalRequired?: boolean;
  [key: string]: unknown;
}

export interface SystemHealthView {
  status: string;
  version?: string;
  database?: string;
  provider?: string;
  uptimeSeconds?: number;
  [key: string]: unknown;
}

export interface JournalEventView {
  id: string;
  sequence?: number;
  type: string;
  goalId?: string;
  agentId?: string;
  taskId?: string;
  timestamp: string;
  payload: Record<string, unknown>;
}

export type TrustedComponentType =
  | "goal-overview"
  | "task-graph"
  | "agent-processes"
  | "context-allocation"
  | "approval-queue"
  | "artifact-viewer"
  | "verification-status"
  | "event-timeline"
  | "memory-index"
  | "capability-index"
  | "system-status";

export interface TrustedComponentSpec {
  id: string;
  type: TrustedComponentType | string;
  title?: string;
  span?: "full" | "wide" | "half" | "third";
  props?: Record<string, unknown>;
  placement?: { column: number; row: number; width: number; height: number };
  dataBindings?: Array<Record<string, unknown>>;
  actionIds?: string[];
  visibilityRules?: Array<{
    source: string;
    selector: string;
    operator: "equals" | "not_equals" | "in" | "exists" | string;
    value: string | number | boolean | string[] | null;
  }>;
}

export interface TrustedActionSpec {
  id: string;
  type: string;
  label: string;
  payload: Record<string, unknown>;
  requiresConfirmation?: boolean;
}

export interface WorkspaceView {
  id?: string;
  goalId?: string;
  version?: number;
  title?: string;
  description?: string;
  updatedAt?: string;
  components: TrustedComponentSpec[];
  actions?: TrustedActionSpec[];
  [key: string]: unknown;
}

export interface GoalSnapshot {
  goal: GoalView | null;
  tasks: TaskView[];
  agents: AgentView[];
  artifacts: ArtifactView[];
  approvals: ApprovalView[];
  memoryPages: ContextPageView[];
  capabilities: CapabilityView[];
  models: ModelView[];
  workspace: WorkspaceView | null;
  events: JournalEventView[];
  health: SystemHealthView | null;
  verification: RawVerificationResult | null;
}

export interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
    requestId?: string;
  };
  message?: string;
}
