import assert from "node:assert/strict";
import test from "node:test";
import {
  ApprovalListResponseSchema,
  ArtifactListResponseSchema,
  CapabilityListResponseSchema,
  ContextPageViewResponseSchema,
  GoalDetailResponseSchema,
  JournalEventSchema,
  ModelListResponseSchema,
  SynthesisPlanSchema,
  SynthesisResultSchema,
  SynthesisWorkspaceSchema,
  SystemHealthResponseSchema,
  WorkspaceResponseSchema,
} from "@aether-os/contracts";
import { AetherRuntime } from "../src/runtime.js";
import { buildServer } from "../src/server.js";

test("minimum HTTP API validates envelopes and drives the complete demo", async () => {
  const runtime = new AetherRuntime({
    databasePath: ":memory:",
    stepDelayMs: 0,
  });
  const app = await buildServer({ runtime, serveStatic: false });
  try {
    const health = await app.inject({
      method: "GET",
      url: "/v1/system/health",
    });
    assert.equal(health.statusCode, 200);
    SystemHealthResponseSchema.parse(health.json());

    const invalid = await app.inject({
      method: "POST",
      url: "/v1/goals",
      payload: { intent: "" },
    });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error.code, "validation_failed");

    const demo = await app.inject({
      method: "POST",
      url: "/v1/demo",
      payload: { autoRun: true },
    });
    assert.equal(demo.statusCode, 202);
    const { goalId } = demo.json() as { goalId: string };
    await runtime.scheduler.waitForIdle(goalId);

    const detailAtApproval = await app.inject({
      method: "GET",
      url: `/v1/goals/${goalId}`,
    });
    assert.equal(detailAtApproval.statusCode, 200);
    const detail = GoalDetailResponseSchema.parse(detailAtApproval.json());
    assert.equal(detail.data.goal.status, "awaiting_approval");
    assert.equal(detail.data.pendingApprovalCount, 1);

    const approvalResponse = await app.inject({
      method: "GET",
      url: `/v1/approvals?goalId=${goalId}&status=pending`,
    });
    const approvals = ApprovalListResponseSchema.parse(approvalResponse.json());
    assert.equal(approvals.data.length, 1);

    const artifacts = await app.inject({
      method: "GET",
      url: `/v1/goals/${goalId}/artifacts`,
    });
    ArtifactListResponseSchema.parse(artifacts.json());
    const capabilities = await app.inject({
      method: "GET",
      url: "/v1/capabilities",
    });
    CapabilityListResponseSchema.parse(capabilities.json());
    const models = await app.inject({ method: "GET", url: "/v1/models" });
    const modelList = ModelListResponseSchema.parse(models.json());
    assert.ok(
      modelList.data.some(
        ({ providerId }) => providerId === "deterministic.default",
      ),
    );
    const workspace = await app.inject({
      method: "GET",
      url: `/v1/goals/${goalId}/workspace`,
    });
    WorkspaceResponseSchema.parse(workspace.json());

    const synthesisGoal = runtime.compiler.create({
      intent: "Plan a trusted launch-readiness component",
    });
    await runtime.compiler.compile(synthesisGoal.id);
    const coordinator = runtime
      .goalDetail(synthesisGoal.id)
      .agents.find(({ role }) => role === "Goal coordinator");
    assert.ok(coordinator);
    const timestamp = new Date().toISOString();
    const synthesis = await app.inject({
      method: "POST",
      url: "/v1/synthesis/dry-run",
      payload: {
        id: "synthesis_api_test",
        parentGoalId: synthesisGoal.id,
        requestedByAgentId: coordinator.id,
        requestedCapabilityOrInterface:
          "A trusted launch-readiness workspace component",
        functionalRequirements: ["Render deterministic readiness checks"],
        securityConstraints: [
          "Do not execute generated code or install packages",
        ],
        allowedFilesystemScope: {
          roots: ["workspace://synthesis_api_test/source"],
          readOnly: false,
          allowSymlinks: false,
        },
        allowedNetworkScope: {
          mode: "none",
          allowedHosts: [],
          allowedPorts: [],
        },
        requiredTests: [
          {
            id: "test_component_contract",
            name: "Component contract test",
            command: ["npm", "test"],
            timeoutSeconds: 60,
            required: true,
          },
        ],
        approvalPolicy: synthesisGoal.approvalPolicy,
        outputPackageContract: {
          packageId: "package_launch_readiness",
          packageType: "workspace_component",
          expectedFiles: ["manifest.json", "dist/index.js"],
          manifestSchema: { type: "object", required: ["id", "version"] },
          requireSignature: true,
        },
        dryRun: true,
        status: "requested",
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    });
    assert.equal(synthesis.statusCode, 200);
    const synthesisBundle = synthesis.json().data;
    SynthesisPlanSchema.parse(synthesisBundle.plan);
    const synthesisWorkspace = SynthesisWorkspaceSchema.parse(
      synthesisBundle.workspace,
    );
    const synthesisResult = SynthesisResultSchema.parse(synthesisBundle.result);
    assert.ok(
      synthesisWorkspace.destroyedAt,
      "the conceptual dry-run workspace must already be destroyed",
    );
    assert.equal(synthesisResult.status, "dry_run_completed");
    assert.equal(synthesisResult.installablePackage, null);
    assert.match(
      synthesisResult.summary,
      /No generated code ran and no package was installed/,
    );
    assert.ok(
      runtime.artifacts
        .list(synthesisGoal.id)
        .some(
          ({ name, metadata }) =>
            name === "Software synthesis dry-run plan" &&
            metadata.dryRun === true,
        ),
    );
    assert.ok(
      !runtime.journal
        .list(synthesisGoal.id)
        .some(({ type }) => type === "capability.invoked"),
    );

    const contextAddress =
      detail.data.agents[0]?.contextAllocation.pageReferences[0]?.address;
    assert.ok(contextAddress);
    const contextView = await app.inject({
      method: "GET",
      url: `/v1/memory/pages/${encodeURIComponent(contextAddress)}?goalId=${goalId}&agentId=${detail.data.agents[0]?.id}&purpose=user_inspection`,
    });
    assert.equal(contextView.statusCode, 200);
    ContextPageViewResponseSchema.parse(contextView.json());

    const eventBatch = await app.inject({
      method: "GET",
      url: `/v1/goals/${goalId}/events?afterSequence=0`,
      headers: { accept: "application/json" },
    });
    assert.equal(eventBatch.statusCode, 200);
    const batch = eventBatch.json() as {
      events: unknown[];
      lastSequence: number;
    };
    assert.ok(batch.lastSequence > 0);
    batch.events.forEach((event) => JournalEventSchema.parse(event));

    const approvalId = approvals.data[0]?.id;
    assert.ok(approvalId);
    const approved = await app.inject({
      method: "POST",
      url: `/v1/approvals/${approvalId}/approve`,
      headers: { "x-aether-user-id": "api.test-user" },
      payload: { reason: "Exercise the verified local dry-run" },
    });
    assert.equal(approved.statusCode, 200);
    await runtime.scheduler.waitForIdle(goalId);

    const finalDetail = GoalDetailResponseSchema.parse(
      (await app.inject({ method: "GET", url: `/v1/goals/${goalId}` })).json(),
    );
    assert.equal(finalDetail.data.goal.status, "completed");
    assert.equal(finalDetail.data.verification?.status, "passed");

    const notFound = await app.inject({
      method: "GET",
      url: "/v1/goals/goal_does_not_exist",
    });
    assert.equal(notFound.statusCode, 404);
    assert.equal(notFound.json().error.code, "not_found");
  } finally {
    await app.close();
  }
});
