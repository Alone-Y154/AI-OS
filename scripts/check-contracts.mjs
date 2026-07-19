import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const generatedRoot = resolve(workspaceRoot, "contracts/generated");

function snapshot(directory) {
  const result = new Map();
  const visit = (candidate) => {
    for (const name of readdirSync(candidate).sort()) {
      const path = resolve(candidate, name);
      if (statSync(path).isDirectory()) visit(path);
      else {
        const key = relative(directory, path).replaceAll("\\", "/");
        result.set(
          key,
          createHash("sha256").update(readFileSync(path)).digest("hex"),
        );
      }
    }
  };
  visit(directory);
  return result;
}

const before = snapshot(generatedRoot);
const npmCli = process.env.npm_execpath;
if (!npmCli)
  throw new Error("Run this drift check through `npm run contracts:check`.");
const generation = spawnSync(
  process.execPath,
  [npmCli, "run", "generate", "-w", "@aether-os/contracts"],
  {
    cwd: workspaceRoot,
    stdio: "inherit",
  },
);
if (generation.error) throw generation.error;
if (generation.status !== 0) process.exit(generation.status ?? 1);

const after = snapshot(generatedRoot);
const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
  (path) => before.get(path) !== after.get(path),
);
if (changed.length > 0) {
  console.error("Generated contracts were stale. Regenerated files:");
  for (const path of changed) console.error(`- contracts/generated/${path}`);
  console.error(
    "Review and commit the regenerated contract outputs, then run the check again.",
  );
  process.exit(1);
}

console.log(`Generated contract drift check passed (${after.size} files).`);
