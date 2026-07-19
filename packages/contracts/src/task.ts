import { z } from "zod";

import {
  IdSchema,
  IsoTimestampSchema,
  JsonSchemaDocumentSchema,
  SemanticAddressSchema,
} from "./common.js";

export const TaskStateValues = [
  "pending",
  "blocked",
  "ready",
  "running",
  "awaiting_approval",
  "verifying",
  "completed",
  "failed",
  "cancelled",
] as const;
export const TaskStateSchema = z.enum(TaskStateValues);
export type TaskState = z.infer<typeof TaskStateSchema>;

export const TaskKindValues = [
  "planning",
  "research",
  "synthesis",
  "action",
  "approval",
  "verification",
] as const;
export const TaskKindSchema = z.enum(TaskKindValues);
export type TaskKind = z.infer<typeof TaskKindSchema>;

export const TaskOutputContractSchema = z.strictObject({
  description: z.string().min(1).max(4000),
  artifactKinds: z.array(z.string().min(1).max(128)),
  schema: JsonSchemaDocumentSchema.nullable(),
});
export type TaskOutputContract = z.infer<typeof TaskOutputContractSchema>;

export const VerificationRequirementSchema = z.strictObject({
  id: IdSchema,
  description: z.string().min(1).max(2000),
  kind: z.enum([
    "schema",
    "artifact",
    "state",
    "permission",
    "provenance",
    "test",
    "approval",
  ]),
  required: z.boolean(),
});
export type VerificationRequirement = z.infer<
  typeof VerificationRequirementSchema
>;

export const VerificationContractSchema = z.strictObject({
  requirements: z.array(VerificationRequirementSchema).min(1),
  independentVerifierRequired: z.boolean(),
});
export type VerificationContract = z.infer<typeof VerificationContractSchema>;

export const TaskNodeSchema = z.strictObject({
  id: IdSchema,
  goalId: IdSchema,
  parentTaskId: IdSchema.nullable(),
  title: z.string().min(1).max(256),
  description: z.string().min(1).max(8000),
  kind: TaskKindSchema,
  dependencyIds: z.array(IdSchema),
  assignedAgentId: IdSchema.nullable(),
  requiredContext: z.array(SemanticAddressSchema),
  requiredCapabilities: z.array(IdSchema),
  outputContract: TaskOutputContractSchema,
  verificationContract: VerificationContractSchema,
  state: TaskStateSchema,
  priority: z.number().int().min(0).max(100),
  attempt: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  blockedReason: z.string().min(1).max(2000).nullable(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  startedAt: IsoTimestampSchema.nullable(),
  completedAt: IsoTimestampSchema.nullable(),
});
export type TaskNode = z.infer<typeof TaskNodeSchema>;

export const TaskEdgeSchema = z.strictObject({
  fromTaskId: IdSchema,
  toTaskId: IdSchema,
  type: z.enum(["depends_on", "parent_of"]),
});
export type TaskEdge = z.infer<typeof TaskEdgeSchema>;

export const TaskGraphSchema = z
  .strictObject({
    goalId: IdSchema,
    nodes: z.array(TaskNodeSchema).min(1),
    edges: z.array(TaskEdgeSchema),
    version: z.number().int().positive(),
    createdAt: IsoTimestampSchema,
    updatedAt: IsoTimestampSchema,
  })
  .superRefine((graph, context) => {
    const nodeIndexById = new Map(
      graph.nodes.map((node, nodeIndex) => [node.id, nodeIndex] as const),
    );
    const ids = new Set(nodeIndexById.keys());
    if (ids.size !== graph.nodes.length) {
      context.addIssue({
        code: "custom",
        path: ["nodes"],
        message: "Task IDs must be unique",
      });
    }
    graph.nodes.forEach((node, nodeIndex) => {
      if (node.goalId !== graph.goalId) {
        context.addIssue({
          code: "custom",
          path: ["nodes", nodeIndex, "goalId"],
          message: "Every task must belong to the graph goal",
        });
      }
      const dependencyIds = new Set<string>();
      node.dependencyIds.forEach((dependencyId, dependencyIndex) => {
        if (dependencyId === node.id) {
          context.addIssue({
            code: "custom",
            path: ["nodes", nodeIndex, "dependencyIds", dependencyIndex],
            message: "A task cannot depend on itself",
          });
        }
        if (dependencyIds.has(dependencyId)) {
          context.addIssue({
            code: "custom",
            path: ["nodes", nodeIndex, "dependencyIds", dependencyIndex],
            message: `Duplicate dependency ${dependencyId}`,
          });
        }
        dependencyIds.add(dependencyId);
        if (!ids.has(dependencyId)) {
          context.addIssue({
            code: "custom",
            path: ["nodes", nodeIndex, "dependencyIds", dependencyIndex],
            message: `Unknown dependency ${dependencyId}`,
          });
        }
      });
      if (node.parentTaskId === node.id) {
        context.addIssue({
          code: "custom",
          path: ["nodes", nodeIndex, "parentTaskId"],
          message: "A task cannot be its own parent",
        });
      } else if (node.parentTaskId !== null && !ids.has(node.parentTaskId)) {
        context.addIssue({
          code: "custom",
          path: ["nodes", nodeIndex, "parentTaskId"],
          message: `Unknown parent task ${node.parentTaskId}`,
        });
      }
    });

    const edgeCounts = new Map<string, number>();
    graph.edges.forEach((edge, edgeIndex) => {
      if (!ids.has(edge.fromTaskId)) {
        context.addIssue({
          code: "custom",
          path: ["edges", edgeIndex, "fromTaskId"],
          message: `Unknown edge source ${edge.fromTaskId}`,
        });
      }
      if (!ids.has(edge.toTaskId)) {
        context.addIssue({
          code: "custom",
          path: ["edges", edgeIndex, "toTaskId"],
          message: `Unknown edge target ${edge.toTaskId}`,
        });
      }
      if (edge.fromTaskId === edge.toTaskId) {
        context.addIssue({
          code: "custom",
          path: ["edges", edgeIndex],
          message: "A task edge cannot reference the same task at both ends",
        });
      }

      const edgeKey = taskEdgeKey(edge.type, edge.fromTaskId, edge.toTaskId);
      const edgeCount = (edgeCounts.get(edgeKey) ?? 0) + 1;
      edgeCounts.set(edgeKey, edgeCount);
      if (edgeCount > 1) {
        context.addIssue({
          code: "custom",
          path: ["edges", edgeIndex],
          message: "Task edges must be unique",
        });
      }

      const sourceIndex = nodeIndexById.get(edge.fromTaskId);
      const source =
        sourceIndex === undefined ? undefined : graph.nodes[sourceIndex];
      const targetIndex = nodeIndexById.get(edge.toTaskId);
      const target =
        targetIndex === undefined ? undefined : graph.nodes[targetIndex];
      if (
        edge.type === "depends_on" &&
        source !== undefined &&
        !source.dependencyIds.includes(edge.toTaskId)
      ) {
        context.addIssue({
          code: "custom",
          path: ["edges", edgeIndex],
          message:
            "A depends_on edge must match the source task's dependencyIds",
        });
      }
      if (
        edge.type === "parent_of" &&
        target !== undefined &&
        target.parentTaskId !== edge.fromTaskId
      ) {
        context.addIssue({
          code: "custom",
          path: ["edges", edgeIndex],
          message: "A parent_of edge must match the target task's parentTaskId",
        });
      }
    });

    graph.nodes.forEach((node, nodeIndex) => {
      node.dependencyIds.forEach((dependencyId, dependencyIndex) => {
        if (
          edgeCounts.get(taskEdgeKey("depends_on", node.id, dependencyId)) !== 1
        ) {
          context.addIssue({
            code: "custom",
            path: ["nodes", nodeIndex, "dependencyIds", dependencyIndex],
            message: `Dependency ${dependencyId} must have exactly one matching depends_on edge`,
          });
        }
      });
      if (
        node.parentTaskId !== null &&
        edgeCounts.get(taskEdgeKey("parent_of", node.parentTaskId, node.id)) !==
          1
      ) {
        context.addIssue({
          code: "custom",
          path: ["nodes", nodeIndex, "parentTaskId"],
          message: `Parent ${node.parentTaskId} must have exactly one matching parent_of edge`,
        });
      }
    });

    if (
      containsTaskCycle(
        graph.nodes.map((node) => ({
          id: node.id,
          predecessorIds: node.dependencyIds,
        })),
        ids,
      )
    ) {
      context.addIssue({
        code: "custom",
        path: ["nodes"],
        message: "Task dependencies must be acyclic",
      });
    }

    if (
      containsTaskCycle(
        graph.nodes.map((node) => ({
          id: node.id,
          predecessorIds: node.parentTaskId === null ? [] : [node.parentTaskId],
        })),
        ids,
      )
    ) {
      context.addIssue({
        code: "custom",
        path: ["nodes"],
        message: "Task parent relationships must be acyclic",
      });
    }
  });
export type TaskGraph = z.infer<typeof TaskGraphSchema>;

function taskEdgeKey(
  type: TaskEdge["type"],
  fromTaskId: string,
  toTaskId: string,
): string {
  return `${type}\u0000${fromTaskId}\u0000${toTaskId}`;
}

function containsTaskCycle(
  nodes: ReadonlyArray<{
    id: string;
    predecessorIds: readonly string[];
  }>,
  validIds: ReadonlySet<string>,
): boolean {
  const successors = new Map<string, Set<string>>(
    nodes.map((node) => [node.id, new Set<string>()]),
  );
  const indegrees = new Map(nodes.map((node) => [node.id, 0]));

  for (const node of nodes) {
    for (const predecessorId of new Set(node.predecessorIds)) {
      if (!validIds.has(predecessorId)) {
        continue;
      }
      successors.get(predecessorId)?.add(node.id);
      indegrees.set(node.id, (indegrees.get(node.id) ?? 0) + 1);
    }
  }

  const ready = nodes
    .map((node) => node.id)
    .filter((id) => indegrees.get(id) === 0);
  let visited = 0;
  for (let readyIndex = 0; readyIndex < ready.length; readyIndex += 1) {
    const taskId = ready[readyIndex];
    if (taskId === undefined) {
      continue;
    }
    visited += 1;
    for (const successorId of successors.get(taskId) ?? []) {
      const nextIndegree = (indegrees.get(successorId) ?? 0) - 1;
      indegrees.set(successorId, nextIndegree);
      if (nextIndegree === 0) {
        ready.push(successorId);
      }
    }
  }

  return visited !== nodes.length;
}
