import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { GoalContract } from "@aether-os/contracts";
import { DEMO_INTENT } from "../src/goals/goal-compiler.js";
import { AetherRuntime } from "../src/runtime.js";

test("SQLite migrations persist contracts and append-only events across restart", async () => {
  const directory = mkdtempSync(join(tmpdir(), "aether-kernel-test-"));
  const databasePath = join(directory, "state.sqlite3");
  let goalId = "";
  try {
    const first = new AetherRuntime({ databasePath, stepDelayMs: 0 });
    const created = first.compiler.create({ intent: DEMO_INTENT });
    goalId = created.id;
    await first.compiler.compile(goalId);
    const eventCount = first.journal.list(goalId).length;
    assert.ok(eventCount > 10);
    assert.throws(
      () =>
        first.store.database
          .prepare("DELETE FROM events WHERE goal_id = ?")
          .run(goalId),
      /append-only/,
    );
    first.close();

    const second = new AetherRuntime({ databasePath, stepDelayMs: 0 });
    assert.equal(second.store.getGoal<GoalContract>(goalId).status, "compiled");
    assert.equal(second.goalDetail(goalId).agents.length, 6);
    assert.ok(second.journal.list(goalId).length >= eventCount);
    second.store.assertHealthy();
    second.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
