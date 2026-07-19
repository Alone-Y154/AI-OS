import { resolve } from "node:path";
import { DeterministicModelProvider } from "./models/model-provider.js";
import { AetherRuntime } from "./runtime.js";
import {
  DEFAULT_ALPHA_BACKEND_SOCKET,
  startAlphaBackendServer,
} from "./ipc/alpha-backend-server.js";

interface CliOptions {
  listen: string;
  dataDirectory: string;
  socketMode: number;
}

function parseMode(value: string): number {
  if (!/^[0-7]{3,4}$/.test(value)) {
    throw new Error("--socket-mode must be a three- or four-digit octal mode");
  }
  const mode = Number.parseInt(value, 8);
  if ((mode & 0o007) !== 0) {
    throw new Error("The private aetherd socket must not be world-accessible");
  }
  return mode;
}

function parseArgs(argv: string[]): CliOptions {
  let listen =
    process.env.AETHER_ALPHA_BACKEND_SOCKET ?? DEFAULT_ALPHA_BACKEND_SOCKET;
  let dataDirectory = process.env.AETHER_DATA_DIR ?? ".aether-alpha";
  let socketMode = parseMode(
    process.env.AETHER_ALPHA_BACKEND_SOCKET_MODE ?? "0660",
  );
  for (let index = 0; index < argv.length; index += 1) {
    const option = argv[index];
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for '${option ?? "unknown option"}'`);
    }
    if (option === "--listen") listen = value;
    else if (option === "--data-dir") dataDirectory = value;
    else if (option === "--socket-mode") socketMode = parseMode(value);
    else throw new Error(`Unknown option '${option}'`);
    index += 1;
  }
  return { listen, dataDirectory: resolve(dataDirectory), socketMode };
}

const options = parseArgs(process.argv.slice(2));
const runtime = new AetherRuntime({
  config: { dataDirectory: options.dataDirectory },
  databasePath: resolve(options.dataDirectory, "aether.sqlite3"),
  providers: [new DeterministicModelProvider()],
  defaultProviderId: "deterministic.default",
});
const server = await startAlphaBackendServer({
  socketPath: options.listen,
  socketMode: options.socketMode,
  runtime,
});

let stopping = false;
const shutdown = async (signal: string): Promise<void> => {
  if (stopping) return;
  stopping = true;
  process.stdout.write(`aetherd alpha stopping (${signal})\n`);
  await server.close();
  await runtime.shutdown();
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

process.stdout.write(
  `aetherd Phase 1 non-authoritative IPC ready at ${server.socketPath}\n`,
);
