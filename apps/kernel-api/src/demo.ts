import { DEMO_INTENT } from "./goals/goal-compiler.js";
import { AetherRuntime } from "./runtime.js";

const runtime = new AetherRuntime();
try {
  const goal = runtime.compiler.create({ intent: DEMO_INTENT });
  await runtime.compiler.compile(goal.id);
  runtime.scheduler.start(goal.id);
  await runtime.scheduler.waitForIdle(goal.id);
  const pending = runtime.store.listApprovals({
    goalId: goal.id,
    status: "pending",
  });
  process.stdout.write(
    `${JSON.stringify(
      {
        goalId: goal.id,
        status: runtime.store.getGoal(goal.id).status,
        pendingApprovalIds: pending.map((approval) => approval.id),
        next: `POST /v1/approvals/${String(pending[0]?.id ?? "<approval_id>")}/approve`,
      },
      null,
      2,
    )}\n`,
  );
} finally {
  runtime.close();
}
