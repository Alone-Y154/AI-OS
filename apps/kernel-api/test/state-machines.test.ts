import assert from "node:assert/strict";
import test from "node:test";
import {
  assertAgentTransition,
  assertGoalTransition,
  assertTaskTransition,
} from "../src/domain/state-machines.js";
import { KernelError } from "../src/errors.js";

test("explicit state machines permit legal progress and reject silent jumps", () => {
  assert.doesNotThrow(() => assertGoalTransition("draft", "compiled"));
  assert.doesNotThrow(() =>
    assertAgentTransition("running", "awaiting_approval"),
  );
  assert.doesNotThrow(() =>
    assertTaskTransition("awaiting_approval", "running"),
  );

  assert.throws(
    () => assertGoalTransition("draft", "completed"),
    (error: unknown) =>
      error instanceof KernelError &&
      error.code === "INVALID_STATE_TRANSITION" &&
      error.details !== undefined,
  );
  assert.throws(
    () => assertAgentTransition("completed", "running"),
    KernelError,
  );
  assert.throws(
    () => assertTaskTransition("pending", "completed"),
    KernelError,
  );
});
