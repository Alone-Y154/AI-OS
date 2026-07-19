import { spawn } from "node:child_process";
import process from "node:process";
import { PRODUCT_NAME } from "@aether-os/contracts";

try {
  process.loadEnvFile?.();
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

const npmCli = process.env.npm_execpath;
if (!npmCli) {
  throw new Error("Run the demo launcher through `npm run demo`.");
}

const productName = process.env.AETHER_PRODUCT_NAME ?? PRODUCT_NAME;
const apiOrigin = process.env.AETHER_API_URL ?? "http://127.0.0.1:4317";
const desktopOrigin = process.env.AETHER_DESKTOP_URL ?? "http://127.0.0.1:4318";
const children = [];

async function responds(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1_500) });
    return response.ok;
  } catch {
    return false;
  }
}

function startWorkspace(workspace) {
  const child = spawn(
    process.execPath,
    [npmCli, "run", "dev", "-w", workspace],
    {
      stdio: "inherit",
      env: process.env,
    },
  );
  children.push(child);
  return child;
}

async function waitFor(url, label, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await responds(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  throw new Error(`${label} did not become ready at ${url}`);
}

let shuttingDown = false;
function shutdown(signal = "SIGTERM") {
  if (shuttingDown) return;
  shuttingDown = true;
  process.stdin.pause();
  for (const child of children) {
    if (!child.killed) child.kill(signal);
  }
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown(signal));
}

try {
  if (!(await responds(`${apiOrigin}/v1/system/health`))) {
    startWorkspace("@aether/kernel-api");
  }
  if (!(await responds(desktopOrigin))) {
    startWorkspace("@aether/desktop");
  }

  await Promise.all([
    waitFor(`${apiOrigin}/v1/system/health`, `${productName} kernel`),
    waitFor(desktopOrigin, `${productName} desktop`),
  ]);

  const response = await fetch(`${apiOrigin}/v1/demo`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ autoRun: true }),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(
      `Demo start failed (${response.status}): ${JSON.stringify(payload)}`,
    );
  }

  console.log(`${productName} demo started for goal ${payload.goalId}.`);
  console.log(`Desktop: ${desktopOrigin}`);
  console.log(`Goal API: ${apiOrigin}${payload.links.goal}`);
  console.log(
    "The flow will pause in the desktop approval queue before external publication.",
  );

  if (children.length > 0) {
    console.log("Press Ctrl+C to stop the development services.");
    process.stdin.resume();
  }
} catch (error) {
  shutdown();
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
