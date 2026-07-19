import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PRODUCT_NAME } from "@aether-os/contracts";

function isWorkspaceRoot(candidate: string): boolean {
  try {
    const manifest = JSON.parse(
      readFileSync(resolve(candidate, "package.json"), "utf8"),
    ) as { name?: string };
    return manifest.name === "aether-os";
  } catch {
    return false;
  }
}

export function findWorkspaceRoot(): string {
  const starts = [process.cwd(), dirname(fileURLToPath(import.meta.url))];
  for (const start of starts) {
    let candidate = resolve(start);
    for (let depth = 0; depth < 8; depth += 1) {
      if (isWorkspaceRoot(candidate)) return candidate;
      const parent = dirname(candidate);
      if (parent === candidate) break;
      candidate = parent;
    }
  }
  return process.cwd();
}

let environmentLoaded = false;

export function loadRootEnvironment(workspaceRoot = findWorkspaceRoot()): void {
  if (environmentLoaded) return;
  const candidates = [
    process.env.AETHER_ENV_FILE,
    resolve(process.cwd(), ".env"),
    resolve(workspaceRoot, ".env"),
  ].filter((candidate): candidate is string => Boolean(candidate));
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    process.loadEnvFile(candidate);
    environmentLoaded = true;
    return;
  }
  environmentLoaded = true;
}

function integerEnvironment(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) ? value : fallback;
}

function nonnegativeNumberEnvironment(name: string, fallback: number): number {
  const value = Number.parseFloat(process.env[name] ?? "");
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export interface KernelConfig {
  workspaceRoot: string;
  productName: string;
  host: string;
  port: number;
  dataDirectory: string;
  databasePath: string;
  desktopDist: string;
  corsOrigins: string[];
  schedulerStepDelayMs: number;
  defaultMaxCostUsd: number;
}

export function loadKernelConfig(
  overrides: Partial<KernelConfig> = {},
): KernelConfig {
  const workspaceRoot = overrides.workspaceRoot ?? findWorkspaceRoot();
  loadRootEnvironment(workspaceRoot);
  const dataDirectory = resolve(
    workspaceRoot,
    process.env.AETHER_DATA_DIR ?? ".aether",
  );
  return {
    workspaceRoot,
    productName: process.env.AETHER_PRODUCT_NAME ?? PRODUCT_NAME,
    host: process.env.AETHER_HOST ?? "127.0.0.1",
    port: integerEnvironment("AETHER_PORT", 4317),
    dataDirectory,
    databasePath: resolve(dataDirectory, "aether.sqlite3"),
    desktopDist: resolve(
      workspaceRoot,
      process.env.AETHER_DESKTOP_DIST ?? "apps/desktop/dist",
    ),
    corsOrigins: (
      process.env.AETHER_CORS_ORIGIN ??
      "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:4318,http://localhost:4318"
    )
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    schedulerStepDelayMs: integerEnvironment(
      "AETHER_SCHEDULER_STEP_DELAY_MS",
      220,
    ),
    defaultMaxCostUsd: nonnegativeNumberEnvironment(
      "AETHER_DEFAULT_MAX_COST_USD",
      0,
    ),
    ...overrides,
  };
}
