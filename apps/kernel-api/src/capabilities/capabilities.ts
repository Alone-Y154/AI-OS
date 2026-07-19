import {
  CapabilityGrantSchema,
  CapabilityManifestSchema,
  type CapabilityGrant,
  type CapabilityManifest,
  type AgentProcess,
  type GoalContract,
  type JsonObject,
  type TaskNode,
} from "@aether-os/contracts";
import { KernelError } from "../errors.js";
import { EventJournal } from "../events/journal.js";
import { KernelStore } from "../persistence/store.js";
import { id, now } from "../util.js";

export type CapabilityManifestRecord = CapabilityManifest;
export type CapabilityGrantRecord = CapabilityGrant;

const emptyObjectSchema = {
  type: "object",
  additionalProperties: false,
} as const;
const anyObjectSchema = { type: "object", additionalProperties: true } as const;

export const BUILT_IN_CAPABILITIES: readonly CapabilityManifestRecord[] = [
  {
    id: "memory.read",
    version: "1.0.0",
    description: "Resolve an authorized semantic context page",
    inputSchema: {
      type: "object",
      properties: { address: { type: "string" } },
      required: ["address"],
    },
    outputSchema: anyObjectSchema,
    requiredPermissions: ["memory.read"],
    riskClass: "low",
    actionClass: "local_read",
    sideEffectClass: "none",
    supportsDryRun: true,
    supportsRollback: false,
    confirmation: { required: false, actionClasses: [], prompt: null },
    provider: {
      id: "aether.context-mmu",
      name: "Context MMU",
      execution: "local",
    },
    availability: "available",
  },
  {
    id: "memory.write",
    version: "1.0.0",
    description: "Create or version a semantic context page",
    inputSchema: anyObjectSchema,
    outputSchema: anyObjectSchema,
    requiredPermissions: ["memory.write"],
    riskClass: "medium",
    actionClass: "local_write_reversible",
    sideEffectClass: "reversible",
    supportsDryRun: true,
    supportsRollback: true,
    confirmation: { required: false, actionClasses: [], prompt: null },
    provider: {
      id: "aether.context-mmu",
      name: "Context MMU",
      execution: "local",
    },
    availability: "available",
  },
  {
    id: "files.read",
    version: "1.0.0",
    description: "Read files within an explicitly granted local scope",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
    },
    outputSchema: anyObjectSchema,
    requiredPermissions: ["files.read"],
    riskClass: "low",
    actionClass: "local_read",
    sideEffectClass: "none",
    supportsDryRun: true,
    supportsRollback: false,
    confirmation: { required: false, actionClasses: [], prompt: null },
    provider: {
      id: "aether.files",
      name: "Scoped file service",
      execution: "local",
    },
    availability: "unavailable",
  },
  {
    id: "files.write",
    version: "1.0.0",
    description: "Write files within an explicitly granted local scope",
    inputSchema: anyObjectSchema,
    outputSchema: anyObjectSchema,
    requiredPermissions: ["files.write"],
    riskClass: "medium",
    actionClass: "local_write_reversible",
    sideEffectClass: "reversible",
    supportsDryRun: true,
    supportsRollback: true,
    confirmation: { required: false, actionClasses: [], prompt: null },
    provider: {
      id: "aether.files",
      name: "Scoped file service",
      execution: "local",
    },
    availability: "unavailable",
  },
  {
    id: "artifacts.create",
    version: "1.0.0",
    description: "Persist a versioned, provenance-bearing artifact",
    inputSchema: anyObjectSchema,
    outputSchema: anyObjectSchema,
    requiredPermissions: ["artifacts.create"],
    riskClass: "low",
    actionClass: "local_write_reversible",
    sideEffectClass: "reversible",
    supportsDryRun: true,
    supportsRollback: true,
    confirmation: { required: false, actionClasses: [], prompt: null },
    provider: {
      id: "aether.artifacts",
      name: "Artifact store",
      execution: "local",
    },
    availability: "available",
  },
  {
    id: "ui.compose",
    version: "1.0.0",
    description: "Compose a manifest from trusted component identifiers",
    inputSchema: anyObjectSchema,
    outputSchema: anyObjectSchema,
    requiredPermissions: ["ui.compose"],
    riskClass: "low",
    actionClass: "local_write_reversible",
    sideEffectClass: "reversible",
    supportsDryRun: true,
    supportsRollback: true,
    confirmation: { required: false, actionClasses: [], prompt: null },
    provider: {
      id: "aether.interface-composer",
      name: "Trusted interface composer",
      execution: "local",
    },
    availability: "available",
  },
  {
    id: "agents.spawn",
    version: "1.0.0",
    description: "Create a scoped agent process under a goal",
    inputSchema: anyObjectSchema,
    outputSchema: anyObjectSchema,
    requiredPermissions: ["agents.spawn"],
    riskClass: "medium",
    actionClass: "local_write_reversible",
    sideEffectClass: "reversible",
    supportsDryRun: true,
    supportsRollback: true,
    confirmation: { required: false, actionClasses: [], prompt: null },
    provider: {
      id: "aether.scheduler",
      name: "Agent scheduler",
      execution: "local",
    },
    availability: "available",
  },
  {
    id: "models.invoke",
    version: "1.0.0",
    description: "Invoke an assigned model through the provider-neutral fabric",
    inputSchema: anyObjectSchema,
    outputSchema: anyObjectSchema,
    requiredPermissions: ["models.invoke"],
    riskClass: "low",
    actionClass: "local_read",
    sideEffectClass: "none",
    supportsDryRun: true,
    supportsRollback: false,
    confirmation: { required: false, actionClasses: [], prompt: null },
    provider: {
      id: "aether.model-fabric",
      name: "Model fabric",
      execution: "local",
    },
    availability: "available",
  },
  {
    id: "network.read",
    version: "1.0.0",
    description: "Read a network resource through an allow-listed provider",
    inputSchema: anyObjectSchema,
    outputSchema: anyObjectSchema,
    requiredPermissions: ["network.read"],
    riskClass: "medium",
    actionClass: "external_read",
    sideEffectClass: "external",
    supportsDryRun: true,
    supportsRollback: false,
    confirmation: { required: false, actionClasses: [], prompt: null },
    provider: {
      id: "unconfigured",
      name: "No network provider configured",
      execution: "remote",
    },
    availability: "unavailable",
  },
  {
    id: "external.publish",
    version: "1.0.0",
    description: "Publish approved content to an external audience",
    inputSchema: anyObjectSchema,
    outputSchema: anyObjectSchema,
    requiredPermissions: ["external.publish"],
    riskClass: "high",
    actionClass: "external_write",
    sideEffectClass: "external",
    supportsDryRun: true,
    supportsRollback: false,
    confirmation: {
      required: true,
      actionClasses: ["external_write"],
      prompt: "Approve external publication?",
    },
    provider: {
      id: "aether.publication-simulator",
      name: "Publication simulator",
      execution: "local",
    },
    availability: "available",
  },
  {
    id: "deployment.preview",
    version: "1.0.0",
    description: "Create an isolated local preview",
    inputSchema: anyObjectSchema,
    outputSchema: anyObjectSchema,
    requiredPermissions: ["deployment.preview"],
    riskClass: "medium",
    actionClass: "local_write_reversible",
    sideEffectClass: "reversible",
    supportsDryRun: true,
    supportsRollback: true,
    confirmation: { required: false, actionClasses: [], prompt: null },
    provider: {
      id: "unconfigured",
      name: "No deployment provider configured",
      execution: "local",
    },
    availability: "unavailable",
  },
  {
    id: "deployment.production",
    version: "1.0.0",
    description: "Deploy a verified package to a production target",
    inputSchema: anyObjectSchema,
    outputSchema: anyObjectSchema,
    requiredPermissions: ["deployment.production"],
    riskClass: "critical",
    actionClass: "production_deployment",
    sideEffectClass: "external",
    supportsDryRun: true,
    supportsRollback: true,
    confirmation: {
      required: true,
      actionClasses: ["production_deployment"],
      prompt: "Approve production deployment?",
    },
    provider: {
      id: "unconfigured",
      name: "No deployment provider configured",
      execution: "remote",
    },
    availability: "unavailable",
  },
  {
    id: "synthesis.dry-run",
    version: "1.0.0",
    description:
      "Produce an implementation-plan artifact without executing generated code",
    inputSchema: anyObjectSchema,
    outputSchema: anyObjectSchema,
    requiredPermissions: ["synthesis.dry-run"],
    riskClass: "low",
    actionClass: "local_write_reversible",
    sideEffectClass: "reversible",
    supportsDryRun: true,
    supportsRollback: true,
    confirmation: { required: false, actionClasses: [], prompt: null },
    provider: {
      id: "aether.synthesis",
      name: "Dry-run synthesizer",
      execution: "local",
    },
    availability: "available",
  },
] as const;

export class CapabilityKernel {
  constructor(
    private readonly store: KernelStore,
    private readonly journal: EventJournal,
  ) {}

  seedBuiltIns(): void {
    for (const capability of BUILT_IN_CAPABILITIES)
      this.store.putCapability(CapabilityManifestSchema.parse(capability));
  }

  list(): CapabilityManifestRecord[] {
    return this.store
      .listCapabilities<CapabilityManifestRecord>()
      .map((capability) => CapabilityManifestSchema.parse(capability));
  }

  get(capabilityId: string): CapabilityManifestRecord {
    return CapabilityManifestSchema.parse(
      this.store.getCapability<CapabilityManifestRecord>(capabilityId),
    );
  }

  grant(
    goalId: string,
    agentId: string,
    capabilityId: string,
    scope: JsonObject = {},
  ): CapabilityGrantRecord {
    const capability = this.get(capabilityId);
    if (capability.availability === "unavailable") {
      throw new KernelError(
        "POLICY_DENIED",
        `Capability '${capabilityId}' is unavailable`,
        409,
      );
    }
    const existing = this.store
      .listGrants<CapabilityGrantRecord>(agentId)
      .map((candidate) => CapabilityGrantSchema.parse(candidate))
      .find(
        (grant) =>
          grant.capabilityId === capabilityId &&
          grant.goalId === goalId &&
          grant.capabilityVersion === capability.version &&
          grant.revokedAt === null &&
          (grant.expiresAt === null ||
            Date.parse(grant.expiresAt) > Date.now()) &&
          Object.entries(scope).every(
            ([key, value]) =>
              JSON.stringify(grant.scope[key]) === JSON.stringify(value),
          ),
      );
    if (existing) return existing;
    const grant = CapabilityGrantSchema.parse({
      id: id("grant"),
      goalId,
      agentId,
      capabilityId,
      capabilityVersion: capability.version,
      scope,
      constraints: ["goal-scoped", "least-privilege"],
      grantedBy: "policy",
      grantedAt: now(),
      expiresAt: null,
      revokedAt: null,
    });
    this.store.putGrant(grant);
    this.journal.record(goalId, "capability.granted", {
      grantId: grant.id,
      agentId,
      capabilityId,
      scope,
    });
    return grant;
  }

  assertGranted(
    agentId: string,
    capabilityId: string,
    expectedScope: { goalId?: string; taskId?: string } = {},
  ): CapabilityGrantRecord {
    const capability = this.get(capabilityId);
    if (expectedScope.goalId) {
      const goal = this.store.getGoal<GoalContract>(expectedScope.goalId);
      if (
        goal.status === "completed" ||
        goal.status === "failed" ||
        goal.status === "cancelled"
      ) {
        throw new KernelError(
          "POLICY_DENIED",
          `Goal '${goal.id}' is terminal and its grants are no longer active`,
          403,
          {
            goalId: goal.id,
            goalStatus: goal.status,
            capabilityId,
          },
        );
      }
      const agent = this.store.getAgent<AgentProcess>(agentId);
      if (agent.state === "failed" || agent.state === "cancelled") {
        throw new KernelError(
          "POLICY_DENIED",
          `Agent '${agent.id}' is inactive`,
          403,
          {
            agentId,
            agentState: agent.state,
            capabilityId,
          },
        );
      }
      if (expectedScope.taskId) {
        const task = this.store.getTask<TaskNode>(expectedScope.taskId);
        if (task.state === "failed" || task.state === "cancelled") {
          throw new KernelError(
            "POLICY_DENIED",
            `Task '${task.id}' is inactive`,
            403,
            {
              taskId: task.id,
              taskState: task.state,
              capabilityId,
            },
          );
        }
      }
    }
    const grant = this.store
      .listGrants<CapabilityGrantRecord>(agentId)
      .map((candidate) => CapabilityGrantSchema.parse(candidate))
      .find(
        (candidate) =>
          candidate.capabilityId === capabilityId &&
          candidate.capabilityVersion === capability.version &&
          candidate.revokedAt === null &&
          (candidate.expiresAt === null ||
            Date.parse(candidate.expiresAt) > Date.now()) &&
          (!expectedScope.goalId ||
            (candidate.goalId === expectedScope.goalId &&
              candidate.scope.goalId === expectedScope.goalId)) &&
          (!expectedScope.taskId ||
            candidate.scope.taskId === expectedScope.taskId),
      );
    if (!grant) {
      throw new KernelError(
        "POLICY_DENIED",
        `Agent '${agentId}' has no grant for '${capabilityId}'`,
        403,
        {
          agentId,
          capabilityId,
        },
      );
    }
    return grant;
  }
}
