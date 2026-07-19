import { describe, expect, it } from "vitest";
import {
  ALPHA_IPC_PROTOCOL,
  ALPHA_IPC_VERSION,
  AlphaGoalCreateRequestSchema,
  AlphaIpcMethodValues,
  AlphaIpcRequestSchema,
  AlphaIpcResponseSchema,
} from "./alpha-ipc.js";

const request = {
  protocol: ALPHA_IPC_PROTOCOL,
  version: ALPHA_IPC_VERSION,
  requestId: "request_test",
  method: "goal.create",
  params: { intent: "Create an offline alpha workflow" },
} as const;

describe("Phase 1 IPC contracts", () => {
  it("keeps a finite, reviewable method registry", () => {
    expect(AlphaIpcMethodValues).toEqual([
      "alpha.hello",
      "system.health",
      "demo.start",
      "goal.create",
      "goal.list",
      "goal.get",
      "goal.detail",
      "goal.compile",
      "goal.run",
      "goal.cancel",
      "event.poll",
      "task.list",
      "agent.list",
      "artifact.list",
      "workspace.get",
      "memory.list",
      "memory.get",
      "capability.list",
      "approval.list",
      "approval.simulateDecision",
      "model.list",
    ]);
    expect(AlphaIpcMethodValues).not.toContain("approval.approve");
    expect(AlphaIpcMethodValues).not.toContain("file.write");
    expect(AlphaIpcMethodValues).not.toContain("synthesis.run");
  });

  it("accepts exact method envelopes and rejects extra or generic methods", () => {
    expect(AlphaGoalCreateRequestSchema.parse(request)).toEqual(request);
    expect(
      AlphaIpcRequestSchema.safeParse({ ...request, extra: true }).success,
    ).toBe(false);
    expect(
      AlphaIpcRequestSchema.safeParse({
        ...request,
        method: "http.forward",
      }).success,
    ).toBe(false);
    expect(
      AlphaIpcRequestSchema.safeParse({ ...request, version: 2 }).success,
    ).toBe(false);
  });

  it("uses a strict correlated success-or-failure response", () => {
    expect(
      AlphaIpcResponseSchema.parse({
        protocol: ALPHA_IPC_PROTOCOL,
        version: ALPHA_IPC_VERSION,
        requestId: "request_test",
        ok: true,
        result: { authority: "none", effects: "disabled" },
      }).ok,
    ).toBe(true);
    expect(
      AlphaIpcResponseSchema.safeParse({
        protocol: ALPHA_IPC_PROTOCOL,
        version: ALPHA_IPC_VERSION,
        requestId: "request_test",
        ok: false,
        error: {
          code: "alpha_non_authoritative",
          message: "Denied",
          details: {},
          stack: "must not cross the boundary",
        },
      }).success,
    ).toBe(false);
  });
});
