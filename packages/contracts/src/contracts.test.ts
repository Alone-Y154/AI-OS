import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  AgentProcessSchema,
  ApprovalRequestSchema,
  ContextPageSchema,
  GoalContractSchema,
  MemoryResolveRequestSchema,
  TaskGraphSchema,
  VerificationResultSchema,
  WorkspaceManifestSchema,
} from "./index.js";
import {
  ExampleAgentProcess,
  ExampleApprovalRequest,
  ExampleContextPage,
  ExampleGoalContract,
  ExampleMemoryResolveRequest,
  ExampleTaskGraph,
  ExampleVerificationResult,
  ExampleWorkspaceManifest,
} from "./examples.js";
import { ContractSchemaRegistry } from "./registry.js";

describe("authoritative contracts", () => {
  it.each([
    ["goal", GoalContractSchema, ExampleGoalContract],
    ["task graph", TaskGraphSchema, ExampleTaskGraph],
    ["agent", AgentProcessSchema, ExampleAgentProcess],
    ["context page", ContextPageSchema, ExampleContextPage],
    ["approval", ApprovalRequestSchema, ExampleApprovalRequest],
    ["workspace", WorkspaceManifestSchema, ExampleWorkspaceManifest],
    ["verification", VerificationResultSchema, ExampleVerificationResult],
    ["memory resolve", MemoryResolveRequestSchema, ExampleMemoryResolveRequest],
  ])("parses the %s example", (_name, schema, example) => {
    expect(schema.parse(example)).toEqual(example);
  });

  it("can render every registered schema as JSON Schema", () => {
    for (const schema of Object.values(ContractSchemaRegistry)) {
      expect(() =>
        z.toJSONSchema(schema, {
          target: "draft-2020-12",
          io: "input",
          reused: "ref",
          unrepresentable: "any",
        }),
      ).not.toThrow();
    }
  });
});
