import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  ALPHA_IPC_PROTOCOL,
  ALPHA_IPC_VERSION,
  AlphaIpcResponseSchema,
  type AlphaIpcMethod,
  type AlphaIpcResponse,
  type GoalContract,
} from "@aether-os/contracts";
import { AlphaIpcDispatcher } from "../src/ipc/alpha-dispatcher.js";
import { startAlphaBackendServer } from "../src/ipc/alpha-backend-server.js";
import { DeterministicModelProvider } from "../src/models/model-provider.js";
import { AetherRuntime } from "../src/runtime.js";

function runtime(): AetherRuntime {
  return new AetherRuntime({
    databasePath: ":memory:",
    stepDelayMs: 0,
    providers: [new DeterministicModelProvider(0)],
    defaultProviderId: "deterministic.default",
  });
}

function envelope(
  requestId: string,
  method: AlphaIpcMethod,
  params: Record<string, unknown>,
) {
  return {
    protocol: ALPHA_IPC_PROTOCOL,
    version: ALPHA_IPC_VERSION,
    requestId,
    method,
    params,
  };
}

async function hello(dispatcher: AlphaIpcDispatcher) {
  const session = dispatcher.createSession();
  const outcome = await session.dispatch(
    envelope("request_hello", "alpha.hello", {
      clientName: "test-client",
      clientVersion: "0.1.0",
      supportedVersions: [1],
    }),
  );
  assert.equal(outcome.close, false);
  assert.equal(outcome.response.ok, true);
  return session;
}

function result(response: AlphaIpcResponse): Record<string, unknown> {
  assert.equal(response.ok, true);
  assert.equal(typeof response.result, "object");
  assert.ok(response.result !== null && !Array.isArray(response.result));
  return response.result as Record<string, unknown>;
}

test("alpha IPC requires HELLO and rejects non-allowlisted methods", async () => {
  const kernel = runtime();
  try {
    const dispatcher = new AlphaIpcDispatcher(kernel);
    const uninitialized = dispatcher.createSession();
    const beforeHello = await uninitialized.dispatch(
      envelope("request_health", "system.health", {}),
    );
    assert.equal(beforeHello.close, true);
    assert.equal(beforeHello.response.ok, false);

    const session = await hello(dispatcher);
    const forbidden = await session.dispatch({
      protocol: ALPHA_IPC_PROTOCOL,
      version: ALPHA_IPC_VERSION,
      requestId: "request_forbidden",
      method: "approval.approve",
      params: {},
    });
    assert.equal(forbidden.close, false);
    assert.equal(forbidden.response.ok, false);
    if (!forbidden.response.ok) {
      assert.equal(forbidden.response.error.code, "method_not_allowed");
    }
  } finally {
    kernel.close();
  }
});

test("alpha IPC drives a user-created deterministic dry-run through the simulator", async () => {
  const kernel = runtime();
  try {
    const session = await hello(new AlphaIpcDispatcher(kernel));
    const createdResponse = (
      await session.dispatch(
        envelope("request_create", "goal.create", {
          intent: "Build a zero-effect Phase 1 launch plan",
        }),
      )
    ).response;
    const created = result(createdResponse).goal as {
      id: string;
      status: string;
    };
    assert.equal(created.status, "draft");

    const replay = await session.dispatch(
      envelope("request_create", "goal.create", {
        intent: "Build a zero-effect Phase 1 launch plan",
      }),
    );
    assert.deepEqual(replay.response, createdResponse);
    assert.equal(kernel.store.listGoals().length, 1);

    const conflictingReplay = await session.dispatch(
      envelope("request_create", "goal.create", {
        intent: "Different content under the same request ID",
      }),
    );
    assert.equal(conflictingReplay.close, true);
    assert.equal(conflictingReplay.response.ok, false);

    const compiled = await session.dispatch(
      envelope("request_compile", "goal.compile", { goalId: created.id }),
    );
    assert.equal(result(compiled.response).goal instanceof Object, true);
    const running = await session.dispatch(
      envelope("request_run", "goal.run", { goalId: created.id }),
    );
    assert.equal(result(running.response).dryRun, true);
    assert.equal(result(running.response).effects, "disabled");
    await kernel.scheduler.waitForIdle(created.id);
    assert.equal(
      kernel.store.getGoal<GoalContract>(created.id).status,
      "awaiting_approval",
    );

    const approvalsResponse = await session.dispatch(
      envelope("request_approvals", "approval.list", { goalId: created.id }),
    );
    const approvals = result(approvalsResponse.response).approvals as Array<{
      id: string;
      capabilityId: string;
      inputs: { dryRun?: boolean };
    }>;
    assert.equal(approvals.length, 1);
    assert.equal(approvals[0]?.capabilityId, "external.publish");
    assert.equal(approvals[0]?.inputs.dryRun, true);

    const decision = await session.dispatch(
      envelope("request_decision", "approval.simulateDecision", {
        approvalId: approvals[0]?.id,
        outcome: "approved",
        reason: "Exercise the explicitly simulated Phase 1 approval",
      }),
    );
    assert.equal(result(decision.response).simulated, true);
    assert.equal(result(decision.response).externalSideEffectPerformed, false);
    await kernel.scheduler.waitForIdle(created.id);
    assert.equal(
      kernel.store.getGoal<GoalContract>(created.id).status,
      "completed",
    );

    const invocationEvents = kernel.journal
      .list(created.id)
      .filter(({ type }) => type === "capability.invoked");
    assert.ok(invocationEvents.length > 0);
    assert.ok(
      invocationEvents.every(
        ({ payload }) => payload.externalSideEffectPerformed === false,
      ),
    );
    assert.deepEqual(
      kernel.models.list().map(({ id }) => id),
      ["deterministic.default"],
    );
  } finally {
    kernel.close();
  }
});

test("alpha projections are bounded to alpha-labelled goals", async () => {
  const kernel = runtime();
  try {
    const session = await hello(new AlphaIpcDispatcher(kernel));
    const ordinary = kernel.compiler.create({ intent: "Developer HTTP goal" });
    const response = await session.dispatch(
      envelope("request_get", "goal.get", { goalId: ordinary.id }),
    );
    assert.equal(response.response.ok, false);
    if (!response.response.ok) {
      assert.equal(response.response.error.code, "alpha_non_authoritative");
    }
  } finally {
    kernel.close();
  }
});

test("process-wide replay and rate guards survive reconnects", async () => {
  const kernel = runtime();
  try {
    const dispatcher = new AlphaIpcDispatcher(kernel);
    const first = await hello(dispatcher);
    const initial = await first.dispatch(
      envelope("request_shared", "goal.create", {
        intent: "The first process-wide idempotent request",
      }),
    );
    assert.equal(initial.response.ok, true);

    const second = dispatcher.createSession();
    const secondHello = await second.dispatch(
      envelope("request_second_hello", "alpha.hello", {
        clientName: "reconnected-client",
        clientVersion: "0.1.0",
        supportedVersions: [1],
      }),
    );
    assert.equal(secondHello.response.ok, true);
    const conflict = await second.dispatch(
      envelope("request_shared", "goal.create", {
        intent: "Different payload after reconnect",
      }),
    );
    assert.equal(conflict.close, true);
    assert.equal(conflict.response.ok, false);
    if (!conflict.response.ok) {
      assert.equal(conflict.response.error.code, "conflict");
    }
    assert.equal(kernel.store.listGoals().length, 1);

    const rateDispatcher = new AlphaIpcDispatcher(kernel);
    for (let index = 0; index < 60; index += 1) {
      const session = rateDispatcher.createSession();
      const acceptedHello = await session.dispatch(
        envelope(`rate_hello_${index}`, "alpha.hello", {
          clientName: "rate-test",
          clientVersion: "0.1.0",
          supportedVersions: [1],
        }),
      );
      assert.equal(acceptedHello.response.ok, true);
      const health = await session.dispatch(
        envelope(`rate_health_${index}`, "system.health", {}),
      );
      assert.equal(health.response.ok, true);
    }
    const reconnected = rateDispatcher.createSession();
    const limited = await reconnected.dispatch(
      envelope("rate_hello_over_limit", "alpha.hello", {
        clientName: "rate-test",
        clientVersion: "0.1.0",
        supportedVersions: [1],
      }),
    );
    assert.equal(limited.response.ok, false);
    if (!limited.response.ok) {
      assert.equal(limited.response.error.code, "quota_exceeded");
    }
  } finally {
    kernel.close();
  }
});

test("private backend uses bounded length-prefixed local IPC without a network listener", async () => {
  const kernel = runtime();
  const directory = mkdtempSync(join(tmpdir(), "aether-alpha-ipc-"));
  const socketPath =
    process.platform === "win32"
      ? `\\\\.\\pipe\\aether-alpha-${process.pid}-${randomUUID()}`
      : join(directory, "aetherd.sock");
  const server = await startAlphaBackendServer({
    socketPath,
    runtime: kernel,
  });
  try {
    const response = await new Promise<AlphaIpcResponse>((resolve, reject) => {
      const socket = connect(socketPath);
      let buffered = Buffer.alloc(0);
      socket.once("error", reject);
      socket.on("data", (chunk) => {
        buffered = Buffer.concat([buffered, chunk]);
        if (buffered.length < 4) return;
        const length = buffered.readUInt32BE(0);
        if (buffered.length < 4 + length) return;
        const parsed = AlphaIpcResponseSchema.parse(
          JSON.parse(buffered.subarray(4, 4 + length).toString("utf8")),
        );
        socket.end();
        resolve(parsed);
      });
      socket.once("connect", () => {
        const payload = Buffer.from(
          JSON.stringify(
            envelope("request_transport", "alpha.hello", {
              clientName: "transport-test",
              clientVersion: "0.1.0",
              supportedVersions: [1],
            }),
          ),
        );
        const header = Buffer.alloc(4);
        header.writeUInt32BE(payload.length);
        socket.write(Buffer.concat([header, payload]));
      });
    });
    assert.equal(response.ok, true);
  } finally {
    await server.close();
    kernel.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
