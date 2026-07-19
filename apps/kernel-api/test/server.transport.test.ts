import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DEMO_INTENT } from "../src/goals/goal-compiler.js";
import { AetherRuntime } from "../src/runtime.js";
import { buildServer } from "../src/server.js";

test("Fastify static v10 serves the production shell and SSE replays canonical events", async () => {
  const staticDirectory = mkdtempSync(join(tmpdir(), "aether-static-test-"));
  writeFileSync(
    join(staticDirectory, "index.html"),
    "<!doctype html><title>Aether static smoke</title>",
    "utf8",
  );
  const runtime = new AetherRuntime({
    databasePath: ":memory:",
    stepDelayMs: 0,
    config: { desktopDist: staticDirectory },
  });
  const app = await buildServer({ runtime, serveStatic: true });
  try {
    const staticResponse = await app.inject({
      method: "GET",
      url: "/",
      headers: { accept: "text/html" },
    });
    assert.equal(staticResponse.statusCode, 200);
    assert.match(staticResponse.body, /Aether static smoke/);

    const goal = runtime.compiler.create({ intent: DEMO_INTENT });
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    const abortController = new AbortController();
    const response = await fetch(
      `${address}/v1/goals/${goal.id}/events?afterSequence=0`,
      {
        headers: { accept: "text/event-stream" },
        signal: abortController.signal,
      },
    );
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get("content-type") ?? "",
      /text\/event-stream/,
    );
    const reader = response.body?.getReader();
    assert.ok(reader);
    const first = await reader.read();
    const text = new TextDecoder().decode(first.value);
    assert.match(text, /: connected/);
    const second = text.includes('"type":"goal.created"')
      ? text
      : new TextDecoder().decode((await reader.read()).value);
    assert.doesNotMatch(second, /event: goal\.created/);
    assert.match(second, /data: \{.*"type":"goal\.created"/);
    abortController.abort();
    await reader.cancel().catch(() => undefined);
  } finally {
    await app.close();
    rmSync(staticDirectory, { recursive: true, force: true });
  }
});

test("SSE replay pages through journals larger than one thousand events", async () => {
  const runtime = new AetherRuntime({
    databasePath: ":memory:",
    stepDelayMs: 0,
  });
  const app = await buildServer({ runtime, serveStatic: false });
  try {
    const goal = runtime.compiler.create({ intent: DEMO_INTENT });
    for (let index = 0; index < 1_005; index += 1) {
      runtime.journal.record(goal.id, "error.recorded", { replayIndex: index });
    }
    const expectedLastSequence = runtime.store.maxEventSequence(goal.id);
    const address = await app.listen({ host: "127.0.0.1", port: 0 });
    const abortController = new AbortController();
    const response = await fetch(
      `${address}/v1/goals/${goal.id}/events?afterSequence=0`,
      {
        headers: { accept: "text/event-stream" },
        signal: abortController.signal,
      },
    );
    const reader = response.body?.getReader();
    assert.ok(reader);
    let replay = "";
    while (!replay.includes(`"sequence":${expectedLastSequence}`)) {
      const chunk = await reader.read();
      assert.equal(chunk.done, false);
      replay += new TextDecoder().decode(chunk.value);
    }
    assert.equal(
      (replay.match(/^data: /gm) ?? []).length,
      expectedLastSequence,
    );
    abortController.abort();
    await reader.cancel().catch(() => undefined);
  } finally {
    await app.close();
  }
});

test("goal listing follows its cursor contract without dropping records", async () => {
  const runtime = new AetherRuntime({
    databasePath: ":memory:",
    stepDelayMs: 0,
  });
  const app = await buildServer({ runtime, serveStatic: false });
  try {
    for (let index = 0; index < 3; index += 1) {
      runtime.compiler.create({ intent: `${DEMO_INTENT} Sequence ${index}.` });
    }

    const firstResponse = await app.inject({
      method: "GET",
      url: "/v1/goals?limit=2",
    });
    assert.equal(firstResponse.statusCode, 200);
    const first = firstResponse.json<{
      data: Array<{ id: string }>;
      page: { nextCursor: string | null; total: number };
    }>();
    assert.equal(first.data.length, 2);
    assert.equal(first.page.total, 3);
    assert.equal(first.page.nextCursor, first.data[1]?.id);

    const secondResponse = await app.inject({
      method: "GET",
      url: `/v1/goals?limit=2&cursor=${encodeURIComponent(first.page.nextCursor ?? "")}`,
    });
    assert.equal(secondResponse.statusCode, 200);
    const second = secondResponse.json<{
      data: Array<{ id: string }>;
      page: { nextCursor: string | null; total: number };
    }>();
    assert.equal(second.data.length, 1);
    assert.equal(second.page.total, 3);
    assert.equal(second.page.nextCursor, null);
    assert.equal(
      new Set([...first.data, ...second.data].map(({ id: goalId }) => goalId))
        .size,
      3,
    );

    const invalidResponse = await app.inject({
      method: "GET",
      url: "/v1/goals?cursor=goal_missing",
    });
    assert.equal(invalidResponse.statusCode, 400);
  } finally {
    await app.close();
  }
});
