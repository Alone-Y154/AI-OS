import type {
  AgentProcess,
  GoalContract,
  TaskNode,
  VerificationResult,
} from "@aether-os/contracts";
import { ArtifactStore } from "./artifacts/artifact-store.js";
import { CapabilityKernel } from "./capabilities/capabilities.js";
import {
  PolicyKernel,
  type ApprovalRequestRecord,
} from "./capabilities/policy.js";
import { loadKernelConfig, type KernelConfig } from "./config.js";
import { KernelEventBus } from "./events/event-bus.js";
import { EventJournal } from "./events/journal.js";
import { GoalCompiler } from "./goals/goal-compiler.js";
import { ContextMmu } from "./memory/context-mmu.js";
import { ModelFabric } from "./models/model-fabric.js";
import { ModelPolicyGuard } from "./models/model-policy.js";
import type { ModelProvider } from "./models/model-provider.js";
import { KernelStore } from "./persistence/store.js";
import { AgentScheduler } from "./scheduler/agent-scheduler.js";
import { DryRunSynthesizer } from "./synthesis/dry-run-synthesizer.js";
import { DeterministicVerifier } from "./verification/verifier.js";
import { WorkspaceComposer } from "./workspace/workspace-composer.js";
import { KernelError } from "./errors.js";

export interface RuntimeOptions {
  config?: Partial<KernelConfig>;
  databasePath?: string;
  stepDelayMs?: number;
  providers?: readonly ModelProvider[];
  defaultProviderId?: string;
}

export class AetherRuntime {
  readonly config: KernelConfig;
  readonly store: KernelStore;
  readonly bus: KernelEventBus;
  readonly journal: EventJournal;
  readonly models: ModelFabric;
  readonly modelPolicy: ModelPolicyGuard;
  readonly capabilities: CapabilityKernel;
  readonly policy: PolicyKernel;
  readonly memory: ContextMmu;
  readonly artifacts: ArtifactStore;
  readonly workspaces: WorkspaceComposer;
  readonly verifier: DeterministicVerifier;
  readonly compiler: GoalCompiler;
  readonly scheduler: AgentScheduler;
  readonly synthesis: DryRunSynthesizer;

  constructor(options: RuntimeOptions = {}) {
    this.config = loadKernelConfig(options.config);
    this.store = new KernelStore(
      options.databasePath ?? this.config.databasePath,
    );
    this.bus = new KernelEventBus();
    this.journal = new EventJournal(this.store, this.bus);
    this.models = new ModelFabric(options.providers, options.defaultProviderId);
    this.modelPolicy = new ModelPolicyGuard(this.journal);
    this.capabilities = new CapabilityKernel(this.store, this.journal);
    this.capabilities.seedBuiltIns();
    this.policy = new PolicyKernel(this.store, this.capabilities, this.journal);
    this.memory = new ContextMmu(this.store, this.capabilities, this.journal);
    this.artifacts = new ArtifactStore(this.store, this.journal);
    this.workspaces = new WorkspaceComposer(this.store, this.journal);
    this.verifier = new DeterministicVerifier(
      this.store,
      this.artifacts,
      this.journal,
      this.capabilities,
    );
    this.compiler = new GoalCompiler(
      this.store,
      this.journal,
      this.models,
      this.modelPolicy,
      this.capabilities,
      this.memory,
      this.workspaces,
      this.config.defaultMaxCostUsd,
    );
    this.scheduler = new AgentScheduler(
      this.store,
      this.journal,
      this.models,
      this.modelPolicy,
      this.capabilities,
      this.policy,
      this.memory,
      this.artifacts,
      this.workspaces,
      this.verifier,
      { stepDelayMs: options.stepDelayMs ?? this.config.schedulerStepDelayMs },
    );
    this.synthesis = new DryRunSynthesizer(
      this.store,
      this.journal,
      this.capabilities,
      this.artifacts,
      this.models,
      this.modelPolicy,
    );
  }

  goalDetail(goalId: string): {
    goal: GoalContract;
    tasks: TaskNode[];
    agents: AgentProcess[];
    workspace: ReturnType<WorkspaceComposer["compose"]> | null;
    verification: VerificationResult | null;
    pendingApprovalCount: number;
  } {
    const goal = this.store.getGoal<GoalContract>(goalId);
    return {
      goal,
      tasks: this.store.listTasks<TaskNode>(goalId),
      agents: this.store.listAgents<AgentProcess>(goalId),
      workspace:
        this.store.getWorkspaceByGoal<ReturnType<WorkspaceComposer["compose"]>>(
          goalId,
        ) ?? null,
      verification:
        this.store.latestVerification<VerificationResult>(goalId) ?? null,
      pendingApprovalCount: this.store.listApprovals<ApprovalRequestRecord>({
        goalId,
        status: "pending",
      }).length,
    };
  }

  close(): void {
    if (this.scheduler.activeGoalIds().length > 0) {
      throw new KernelError(
        "CONFLICT",
        "Cannot close persistence while scheduler runs are active; call shutdown()",
        409,
      );
    }
    this.store.close();
  }

  async shutdown(): Promise<void> {
    await this.scheduler.shutdown();
    this.store.close();
  }
}
