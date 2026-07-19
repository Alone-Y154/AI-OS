import { AlphaBridge, AlphaBridgeError } from "./alpha-bridge";

const healthResult = {
  product: "AetherOS",
  version: "0.1.0",
  status: "healthy" as const,
  timestamp: "2026-07-19T00:00:00.000Z",
  uptimeSeconds: 42,
  components: [{ id: "aetherd", status: "healthy" as const, message: "Ready" }],
  metadata: {
    authority: "none" as const,
    effects: "disabled" as const,
    persistence: "sqlite" as const,
    eventTransport: "poll" as const,
    architecture: "typescript-modular-monolith" as const,
  },
};

describe("AlphaBridge", () => {
  it("sends only the typed phase1 command envelope and validates its result", async () => {
    const calls: Array<[string, Record<string, unknown> | undefined]> = [];
    const nativeInvoke = async <T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> => {
      calls.push([command, args]);
      return healthResult as T;
    };
    const bridge = new AlphaBridge(nativeInvoke);

    await expect(bridge.call("system.health", {})).resolves.toEqual(
      healthResult,
    );
    expect(calls).toEqual([
      ["phase1_invoke", { request: { method: "system.health", params: {} } }],
    ]);
  });

  it("fails closed when the native result violates the method contract", async () => {
    const bridge = new AlphaBridge(async <T>() => ({ status: "healthy" }) as T);

    await expect(bridge.call("system.health", {})).rejects.toMatchObject({
      code: "invalid_response",
    } satisfies Partial<AlphaBridgeError>);
  });

  it("preserves structured service failures", async () => {
    const bridge = new AlphaBridge(async () => {
      throw {
        code: "alpha_non_authoritative",
        message: "Effects are disabled",
        details: { authority: "none" },
      };
    });

    await expect(bridge.call("demo.start", {})).rejects.toMatchObject({
      code: "alpha_non_authoritative",
      message: "Effects are disabled",
      details: { authority: "none" },
    } satisfies Partial<AlphaBridgeError>);
  });
});
