import { mkdir, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import {
  AgentProcessSchema,
  ApprovalRequestSchema,
  ArtifactViewSchema,
  CapabilityGrantSchema,
  CapabilityManifestSchema,
  ContextPageFaultSchema,
  ContextPageSchema,
  ContextPageViewSchema,
  CreateGoalRequestSchema,
  GoalContractSchema,
  JournalEventSchema,
  MemoryResolveRequestSchema,
  MemoryResolveResponseSchema,
  SynthesisPlanSchema,
  SynthesisRequestSchema,
  SynthesisResultSchema,
  SynthesisVerificationSchema,
  SynthesisWorkspaceSchema,
  SystemHealthSchema,
  TaskGraphSchema,
  TaskNodeSchema,
  VerificationResultSchema,
  WorkspaceManifestSchema,
  InstallablePackageSchema,
} from "../src/index.js";
import {
  ExampleAgentProcess,
  ExampleApprovalRequest,
  ExampleArtifactView,
  ExampleCapabilityGrant,
  ExampleCapabilityManifest,
  ExampleContextPage,
  ExampleContextPageFault,
  ExampleContextPageView,
  ExampleContractBundle,
  ExampleCreateGoalRequest,
  ExampleGoalContract,
  ExampleInstallablePackage,
  ExampleJournalEvent,
  ExampleMemoryResolveRequest,
  ExampleMemoryResolveResponse,
  ExampleSynthesisPlan,
  ExampleSynthesisRequest,
  ExampleSynthesisResult,
  ExampleSynthesisVerification,
  ExampleSynthesisWorkspace,
  ExampleSystemHealth,
  ExampleTaskGraph,
  ExamplePlanningTask,
  ExampleVerificationResult,
  ExampleWorkspaceManifest,
} from "../src/examples.js";
import { CONTRACT_VERSION, ContractSchemaRegistry } from "../src/index.js";

const generatedRoot = fileURLToPath(
  new URL("../../../contracts/generated/", import.meta.url),
);
if (
  basename(generatedRoot) !== "generated" ||
  basename(dirname(generatedRoot)) !== "contracts"
) {
  throw new Error(
    `Refusing to generate contracts outside contracts/generated: ${generatedRoot}`,
  );
}

const schemasDirectory = join(generatedRoot, "schemas");
const examplesDirectory = join(generatedRoot, "examples");

await rm(schemasDirectory, { recursive: true, force: true });
await rm(examplesDirectory, { recursive: true, force: true });
await mkdir(schemasDirectory, { recursive: true });
await mkdir(examplesDirectory, { recursive: true });

const schemaNames = Object.keys(ContractSchemaRegistry).sort();
for (const name of schemaNames) {
  const schema =
    ContractSchemaRegistry[name as keyof typeof ContractSchemaRegistry];
  const generated = z.toJSONSchema(schema, {
    target: "draft-2020-12",
    io: "input",
    reused: "ref",
    unrepresentable: "any",
  });
  const document = {
    $id: `https://contracts.aetheros.local/${CONTRACT_VERSION}/${name}.schema.json`,
    $comment: "Generated from @aether-os/contracts. Do not edit by hand.",
    ...generated,
  };
  await writeJson(join(schemasDirectory, `${name}.schema.json`), document);
}

const exampleRegistry = {
  "goal-contract": [GoalContractSchema, ExampleGoalContract],
  "task-node": [TaskNodeSchema, ExamplePlanningTask],
  "task-graph": [TaskGraphSchema, ExampleTaskGraph],
  "agent-process": [AgentProcessSchema, ExampleAgentProcess],
  "context-page": [ContextPageSchema, ExampleContextPage],
  "context-page-view": [ContextPageViewSchema, ExampleContextPageView],
  "context-page-fault": [ContextPageFaultSchema, ExampleContextPageFault],
  "memory-resolve-request": [
    MemoryResolveRequestSchema,
    ExampleMemoryResolveRequest,
  ],
  "memory-resolve-response": [
    MemoryResolveResponseSchema,
    ExampleMemoryResolveResponse,
  ],
  "capability-manifest": [CapabilityManifestSchema, ExampleCapabilityManifest],
  "capability-grant": [CapabilityGrantSchema, ExampleCapabilityGrant],
  "approval-request": [ApprovalRequestSchema, ExampleApprovalRequest],
  "artifact-view": [ArtifactViewSchema, ExampleArtifactView],
  "workspace-manifest": [WorkspaceManifestSchema, ExampleWorkspaceManifest],
  "verification-result": [VerificationResultSchema, ExampleVerificationResult],
  "journal-event": [JournalEventSchema, ExampleJournalEvent],
  "synthesis-request": [SynthesisRequestSchema, ExampleSynthesisRequest],
  "synthesis-plan": [SynthesisPlanSchema, ExampleSynthesisPlan],
  "synthesis-workspace": [SynthesisWorkspaceSchema, ExampleSynthesisWorkspace],
  "synthesis-result": [SynthesisResultSchema, ExampleSynthesisResult],
  "synthesis-verification": [
    SynthesisVerificationSchema,
    ExampleSynthesisVerification,
  ],
  "installable-package": [InstallablePackageSchema, ExampleInstallablePackage],
  "api-create-goal-request": [
    CreateGoalRequestSchema,
    ExampleCreateGoalRequest,
  ],
  "system-health": [SystemHealthSchema, ExampleSystemHealth],
} as const satisfies Record<string, readonly [z.ZodType, unknown]>;

const exampleNames = Object.keys(exampleRegistry).sort();
for (const name of exampleNames) {
  const [schema, example] =
    exampleRegistry[name as keyof typeof exampleRegistry];
  await writeJson(
    join(examplesDirectory, `${name}.json`),
    schema.parse(example),
  );
}
await writeJson(
  join(examplesDirectory, "launch-plan-contract-bundle.json"),
  ExampleContractBundle,
);

await writeJson(join(generatedRoot, "manifest.json"), {
  contractVersion: CONTRACT_VERSION,
  sourcePackage: "@aether-os/contracts",
  schemas: schemaNames.map((name) => `schemas/${name}.schema.json`),
  examples: [
    ...exampleNames.map((name) => `examples/${name}.json`),
    "examples/launch-plan-contract-bundle.json",
  ],
});

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}
