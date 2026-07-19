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
  throw new Error("Run the development launcher through `npm run dev`.");
}

const children = [
  spawn(process.execPath, [npmCli, "run", "dev", "-w", "@aether/kernel-api"], {
    stdio: "inherit",
    env: process.env,
  }),
  spawn(process.execPath, [npmCli, "run", "dev", "-w", "@aether/desktop"], {
    stdio: "inherit",
    env: process.env,
  }),
];

let shuttingDown = false;
function shutdown(signal = "SIGTERM") {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill(signal);
  }
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown(signal));
}

for (const child of children) {
  child.on("exit", (code, signal) => {
    if (!shuttingDown && code !== 0) {
      shutdown();
      process.exitCode = code ?? (signal ? 1 : 0);
    }
  });
}

console.log(
  `${process.env.AETHER_PRODUCT_NAME ?? PRODUCT_NAME} kernel and desktop are starting. Press Ctrl+C to stop.`,
);
