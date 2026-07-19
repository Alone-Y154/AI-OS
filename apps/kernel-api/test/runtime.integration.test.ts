import assert from "node:assert/strict";
import test from "node:test";
import {
  AgentProcessSchema,
  ApprovalRequestSchema,
  ArtifactViewSchema,
  CapabilityGrantSchema,
  GoalContractSchema,
  JournalEventSchema,
  TaskNodeSchema,
  VerificationResultSchema,
  WorkspaceManifestSchema,
  type GoalContract,
} from "@aether-os/contracts";
import { DEMO_INTENT } from "../src/goals/goal-compiler.js";
import { AetherRuntime } from "../src/runtime.js";

async function runToApproval(runtime: AetherRuntime): Promise<string> {
  const created = runtime.compiler.create({ intent: DEMO_INTENT });
  assert.equal(created.status, "draft");
  const compilation = await runtime.compiler.compile(created.id);
  assert.equal(compilation.goal.status, "compiled");
  runtime.scheduler.start(created.id, { maxConcurrency: 3 });
  await runtime.scheduler.waitForIdle(created.id);
  return created.id;
}

test("real demo flow persists hierarchy, faults context, pauses, approves, verifies, and completes", async () => {
  const runtime = new AetherRuntime({
    databasePath: ":memory:",
    stepDelayMs: 0,
  });
  try {
    const goalId = await runToApproval(runtime);
    const pausedGoal = GoalContractSchema.parse(
      runtime.store.getGoal<GoalContract>(goalId),
    );
    assert.equal(pausedGoal.status, "awaiting_approval");

    const tasks = runtime.goalDetail(goalId).tasks;
    tasks.forEach((task) => TaskNodeSchema.parse(task));
    assert.equal(tasks.length, 6);
    assert.equal(tasks.filter(({ state }) => state === "completed").length, 5);
    assert.equal(
      tasks.filter(({ state }) => state === "awaiting_approval").length,
      1,
    );

    const agents = runtime.goalDetail(goalId).agents;
    agents.forEach((agent) => {
      AgentProcessSchema.parse(agent);
      agent.capabilityGrants.forEach((grant) =>
        CapabilityGrantSchema.parse(grant),
      );
    });
    const coordinator = agents.find(({ role }) => role === "Goal coordinator");
    assert.ok(coordinator);
    assert.equal(coordinator.parentAgentId, null);
    assert.equal(
      agents.filter(({ parentAgentId }) => parentAgentId === coordinator.id)
        .length,
      5,
    );
    assert.ok(
      coordinator.capabilityGrants.some(
        ({ capabilityId }) => capabilityId === "agents.spawn",
      ),
    );

    const approvals = runtime.store.listApprovals({
      goalId,
      status: "pending",
    });
    assert.equal(approvals.length, 1);
    const approval = ApprovalRequestSchema.parse(approvals[0]);
    assert.equal(approval.capabilityId, "external.publish");
    assert.equal(approval.actionClass, "external_write");
    assert.equal(approval.riskClass, "high");
    assert.equal(approval.reversible, false);
    assert.equal(
      runtime.store.latestVerification(goalId),
      undefined,
      "verification must not run before approval",
    );

    const pausedArtifacts = runtime.artifacts.listViews(goalId);
    pausedArtifacts.forEach((artifact) => ArtifactViewSchema.parse(artifact));
    const artifactNames = new Set(
      pausedArtifacts.map(({ artifact }) => artifact.name),
    );
    assert.ok(artifactNames.has("Product brief"));
    assert.ok(artifactNames.has("Implementation outline"));
    assert.ok(artifactNames.has("Project workspace manifest"));

    const beforeDecisionEvents = runtime.journal.list(goalId);
    beforeDecisionEvents.forEach((event) => JournalEventSchema.parse(event));
    assert.ok(
      beforeDecisionEvents.some(({ type }) => type === "context.page_faulted"),
    );
    assert.ok(
      beforeDecisionEvents.some(
        ({ type }) => type === "context.page_fault_resolved",
      ),
    );
    assert.ok(beforeDecisionEvents.some(({ type }) => type === "context.read"));
    assert.ok(
      beforeDecisionEvents.some(({ type }) => type === "approval.requested"),
    );
    assert.ok(
      beforeDecisionEvents.some(({ type }) => type === "agent.created"),
    );

    const decided = runtime.policy.decide(
      approval.id,
      "approved",
      "test.user",
      "Approved for the local dry-run",
    );
    ApprovalRequestSchema.parse(decided);
    runtime.scheduler.resumeApproval(decided);
    await runtime.scheduler.waitForIdle(goalId);

    const completed = GoalContractSchema.parse(
      runtime.store.getGoal<GoalContract>(goalId),
    );
    assert.equal(completed.status, "completed");
    assert.ok(completed.completedAt);
    const verification = VerificationResultSchema.parse(
      runtime.store.latestVerification(goalId),
    );
    assert.equal(verification.status, "passed");
    assert.ok(
      verification.checks.every(
        ({ required, status }) => !required || status === "passed",
      ),
    );
    assert.ok(
      runtime
        .goalDetail(goalId)
        .tasks.every(({ state }) => state === "completed"),
    );
    assert.ok(
      runtime
        .goalDetail(goalId)
        .agents.every(({ state }) => state === "completed"),
    );
    WorkspaceManifestSchema.parse(runtime.goalDetail(goalId).workspace);

    const events = runtime.journal.list(goalId);
    events.forEach((event) => JournalEventSchema.parse(event));
    assert.ok(
      events.some(
        ({ type, payload }) =>
          type === "capability.invoked" &&
          payload.externalSideEffectPerformed === false,
      ),
    );
    assert.ok(events.some(({ type }) => type === "verification.completed"));
    assert.ok(events.some(({ type }) => type === "goal.completed"));
  } finally {
    runtime.close();
  }
});

test("rejecting publication remains policy-compliant and completes without invocation", async () => {
  const runtime = new AetherRuntime({
    databasePath: ":memory:",
    stepDelayMs: 0,
  });
  try {
    const goalId = await runToApproval(runtime);
    const pending = ApprovalRequestSchema.parse(
      runtime.store.listApprovals({ goalId, status: "pending" })[0],
    );
    const rejected = runtime.policy.decide(
      pending.id,
      "rejected",
      "test.user",
      "Keep the launch private",
    );
    runtime.scheduler.resumeApproval(rejected);
    await runtime.scheduler.waitForIdle(goalId);

    assert.equal(
      runtime.store.getGoal<GoalContract>(goalId).status,
      "completed",
    );
    assert.equal(
      runtime.store.latestVerification<{
        status: string;
        id: string;
        goalId: string;
        startedAt: string;
      }>(goalId)?.status,
      "passed",
    );
    const events = runtime.journal.list(goalId);
    assert.ok(!events.some(({ type }) => type === "capability.invoked"));
    assert.ok(
      runtime.artifacts
        .listViews(goalId)
        .some(
          ({ artifact, content }) =>
            artifact.name === "Publication decision record" &&
            String(content.content).includes("rejected"),
        ),
    );
  } finally {
    runtime.close();
  }
});
