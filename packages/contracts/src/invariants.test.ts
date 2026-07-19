import { describe, expect, it } from "vitest";

import {
  ApprovalRequestSchema,
  GoalContractSchema,
  MemoryResolveRequestSchema,
  TaskGraphSchema,
  VerificationResultSchema,
  WorkspaceManifestSchema,
  isValidAgentTransition,
  isValidGoalTransition,
  isValidTaskTransition,
} from "./index.js";
import {
  ExampleApprovalRequest,
  ExampleGoalContract,
  ExampleTaskGraph,
  ExampleVerificationResult,
  ExampleWorkspaceManifest,
} from "./examples.js";

describe("contract invariants", () => {
  it("rejects goal completion without a completion timestamp", () => {
    expect(
      GoalContractSchema.safeParse({
        ...ExampleGoalContract,
        status: "completed",
        completedAt: null,
      }).success,
    ).toBe(false);
  });

  it("rejects an approval status without a matching decision", () => {
    expect(
      ApprovalRequestSchema.safeParse({
        ...ExampleApprovalRequest,
        status: "approved",
      }).success,
    ).toBe(false);
  });

  it("rejects task graphs containing dangling dependencies", () => {
    const nodes = ExampleTaskGraph.nodes.map((node, index) =>
      index === 0 ? { ...node, dependencyIds: ["task.missing"] } : node,
    );
    expect(
      TaskGraphSchema.safeParse({ ...ExampleTaskGraph, nodes }).success,
    ).toBe(false);
  });

  it("rejects task graphs containing self-dependencies", () => {
    const nodes = ExampleTaskGraph.nodes.map((node, index) =>
      index === 0 ? { ...node, dependencyIds: [node.id] } : node,
    );
    const edges = [
      ...ExampleTaskGraph.edges,
      {
        fromTaskId: nodes[0]!.id,
        toTaskId: nodes[0]!.id,
        type: "depends_on" as const,
      },
    ];

    expect(
      TaskGraphSchema.safeParse({ ...ExampleTaskGraph, nodes, edges }).success,
    ).toBe(false);
  });

  it("rejects cyclic task dependencies", () => {
    const [planningTask, publicationTask] = ExampleTaskGraph.nodes;
    const nodes = ExampleTaskGraph.nodes.map((node) =>
      node.id === planningTask!.id
        ? { ...node, dependencyIds: [publicationTask!.id] }
        : node,
    );
    const edges = [
      ...ExampleTaskGraph.edges,
      {
        fromTaskId: planningTask!.id,
        toTaskId: publicationTask!.id,
        type: "depends_on" as const,
      },
    ];

    expect(
      TaskGraphSchema.safeParse({ ...ExampleTaskGraph, nodes, edges }).success,
    ).toBe(false);
  });

  it.each(["fromTaskId", "toTaskId"] as const)(
    "rejects a task edge with an unknown %s",
    (endpoint) => {
      const edges = ExampleTaskGraph.edges.map((edge, index) =>
        index === 0 ? { ...edge, [endpoint]: "task.missing" } : edge,
      );

      expect(
        TaskGraphSchema.safeParse({ ...ExampleTaskGraph, edges }).success,
      ).toBe(false);
    },
  );

  it("rejects a dependency without its canonical edge", () => {
    expect(
      TaskGraphSchema.safeParse({ ...ExampleTaskGraph, edges: [] }).success,
    ).toBe(false);
  });

  it("rejects a depends_on edge not declared by its source task", () => {
    const edges = [
      ...ExampleTaskGraph.edges,
      {
        fromTaskId: ExampleTaskGraph.nodes[0]!.id,
        toTaskId: ExampleTaskGraph.nodes[1]!.id,
        type: "depends_on" as const,
      },
    ];

    expect(
      TaskGraphSchema.safeParse({ ...ExampleTaskGraph, edges }).success,
    ).toBe(false);
  });

  it("enforces parentTaskId and parent_of edge consistency", () => {
    const [parent, child] = ExampleTaskGraph.nodes;
    const nodes = ExampleTaskGraph.nodes.map((node) =>
      node.id === child!.id ? { ...node, parentTaskId: parent!.id } : node,
    );

    expect(
      TaskGraphSchema.safeParse({ ...ExampleTaskGraph, nodes }).success,
    ).toBe(false);
    expect(
      TaskGraphSchema.safeParse({
        ...ExampleTaskGraph,
        nodes,
        edges: [
          ...ExampleTaskGraph.edges,
          {
            fromTaskId: parent!.id,
            toTaskId: child!.id,
            type: "parent_of",
          },
        ],
      }).success,
    ).toBe(true);
  });

  it("rejects cyclic task parent relationships", () => {
    const [planningTask, publicationTask] = ExampleTaskGraph.nodes;
    const nodes = ExampleTaskGraph.nodes.map((node) => ({
      ...node,
      parentTaskId:
        node.id === planningTask!.id ? publicationTask!.id : planningTask!.id,
    }));
    const edges = [
      ...ExampleTaskGraph.edges,
      {
        fromTaskId: publicationTask!.id,
        toTaskId: planningTask!.id,
        type: "parent_of" as const,
      },
      {
        fromTaskId: planningTask!.id,
        toTaskId: publicationTask!.id,
        type: "parent_of" as const,
      },
    ];

    expect(
      TaskGraphSchema.safeParse({ ...ExampleTaskGraph, nodes, edges }).success,
    ).toBe(false);
  });

  it("rejects workspace components that reference unknown actions", () => {
    const components = ExampleWorkspaceManifest.components.map(
      (component, index) =>
        index === 0
          ? { ...component, actionIds: ["action.missing"] }
          : component,
    );
    expect(
      WorkspaceManifestSchema.safeParse({
        ...ExampleWorkspaceManifest,
        components,
      }).success,
    ).toBe(false);
  });

  it("rejects passed verification when a required check failed", () => {
    const checks = ExampleVerificationResult.checks.map((check, index) =>
      index === 0 ? { ...check, status: "failed" as const } : check,
    );
    expect(
      VerificationResultSchema.safeParse({
        ...ExampleVerificationResult,
        checks,
      }).success,
    ).toBe(false);
  });

  it("requires either an address or a semantic query for a page fault", () => {
    expect(
      MemoryResolveRequestSchema.safeParse({
        goalId: "goal.demo",
        agentId: "agent.demo",
        purpose: "test",
      }).success,
    ).toBe(false);
  });

  it("exposes explicit terminal state machines", () => {
    expect(isValidGoalTransition("verifying", "completed")).toBe(true);
    expect(isValidGoalTransition("completed", "running")).toBe(false);
    expect(isValidAgentTransition("awaiting_approval", "running")).toBe(true);
    expect(isValidAgentTransition("failed", "ready")).toBe(false);
    expect(isValidTaskTransition("ready", "running")).toBe(true);
    expect(isValidTaskTransition("completed", "running")).toBe(false);
  });
});
