import { chmodSync, existsSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { dirname } from "node:path";
import {
  ALPHA_IPC_MAX_IN_FLIGHT,
  ALPHA_IPC_MAX_PACKET_BYTES,
  ALPHA_IPC_PROTOCOL,
  ALPHA_IPC_VERSION,
  AlphaIpcFailureResponseSchema,
  type AlphaIpcErrorCode,
  type AlphaIpcResponse,
} from "@aether-os/contracts";
import { AetherRuntime, type RuntimeOptions } from "../runtime.js";
import { AlphaIpcDispatcher } from "./alpha-dispatcher.js";

export const DEFAULT_ALPHA_BACKEND_SOCKET = "/run/aetheros/aetherd.sock";
const FRAME_HEADER_BYTES = 4;
const CONNECTION_TIMEOUT_MS = 120_000;
const MAX_CONNECTIONS = 128;

export interface AlphaBackendServerOptions {
  socketPath?: string;
  socketMode?: number;
  runtime?: AetherRuntime;
  runtimeOptions?: RuntimeOptions;
}

export interface AlphaBackendServer {
  readonly socketPath: string;
  readonly runtime: AetherRuntime;
  close(): Promise<void>;
}

function transportFailure(
  code: AlphaIpcErrorCode,
  message: string,
  details: Record<string, unknown> = {},
): AlphaIpcResponse {
  return AlphaIpcFailureResponseSchema.parse({
    protocol: ALPHA_IPC_PROTOCOL,
    version: ALPHA_IPC_VERSION,
    requestId: "request_invalid",
    ok: false,
    error: { code, message, details },
  });
}

function frame(value: AlphaIpcResponse): Buffer {
  const payload = Buffer.from(JSON.stringify(value), "utf8");
  if (payload.length > ALPHA_IPC_MAX_PACKET_BYTES) {
    throw new Error("Alpha IPC response exceeded the packet limit");
  }
  const header = Buffer.allocUnsafe(FRAME_HEADER_BYTES);
  header.writeUInt32BE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

function removeStaleSocket(socketPath: string): void {
  if (process.platform === "win32" || !existsSync(socketPath)) return;
  const entry = lstatSync(socketPath);
  if (!entry.isSocket()) {
    throw new Error(
      `Refusing to replace non-socket backend path '${socketPath}'`,
    );
  }
  rmSync(socketPath, { force: true });
}

function removeOwnedSocket(socketPath: string): void {
  if (process.platform === "win32" || !existsSync(socketPath)) return;
  try {
    if (lstatSync(socketPath).isSocket()) rmSync(socketPath, { force: true });
  } catch {
    // A runtime-directory manager may already have removed it.
  }
}

function connectionHandler(
  socket: Socket,
  dispatcher: AlphaIpcDispatcher,
): void {
  const session = dispatcher.createSession();
  let buffered = Buffer.alloc(0);
  let inFlight = 0;
  let ending = false;

  socket.setTimeout(CONNECTION_TIMEOUT_MS, () => socket.destroy());
  socket.on("data", (chunk) => {
    if (ending) return;
    buffered = Buffer.concat([buffered, chunk]);
    while (buffered.length >= FRAME_HEADER_BYTES && !ending) {
      const length = buffered.readUInt32BE(0);
      if (length === 0 || length > ALPHA_IPC_MAX_PACKET_BYTES) {
        ending = true;
        socket.end(
          frame(
            transportFailure(
              length === 0 ? "invalid_request" : "quota_exceeded",
              length === 0
                ? "An alpha IPC frame cannot be empty"
                : "The alpha IPC frame exceeds the packet limit",
              { maxPacketBytes: ALPHA_IPC_MAX_PACKET_BYTES },
            ),
          ),
        );
        return;
      }
      if (buffered.length < FRAME_HEADER_BYTES + length) return;
      const payload = buffered.subarray(
        FRAME_HEADER_BYTES,
        FRAME_HEADER_BYTES + length,
      );
      buffered = buffered.subarray(FRAME_HEADER_BYTES + length);

      if (inFlight >= ALPHA_IPC_MAX_IN_FLIGHT) {
        socket.write(
          frame(
            transportFailure(
              "quota_exceeded",
              "The connection exceeded the in-flight request limit",
              { maxInFlight: ALPHA_IPC_MAX_IN_FLIGHT },
            ),
          ),
        );
        continue;
      }
      inFlight += 1;
      let value: unknown = null;
      try {
        value = JSON.parse(payload.toString("utf8"));
      } catch {
        // The session returns a canonical error and closes the connection.
      }
      void session
        .dispatch(value)
        .then(({ response, close }) => {
          if (socket.destroyed) return;
          const encoded = frame(response);
          if (close) {
            ending = true;
            socket.end(encoded);
          } else {
            socket.write(encoded);
          }
        })
        .catch(() => {
          if (!socket.destroyed) {
            ending = true;
            socket.end(
              frame(
                transportFailure(
                  "internal_error",
                  "The alpha IPC dispatcher failed",
                ),
              ),
            );
          }
        })
        .finally(() => {
          inFlight -= 1;
        });
    }
    if (buffered.length > ALPHA_IPC_MAX_PACKET_BYTES + FRAME_HEADER_BYTES) {
      ending = true;
      socket.end(
        frame(
          transportFailure(
            "quota_exceeded",
            "Buffered alpha IPC input exceeds the connection limit",
          ),
        ),
      );
    }
  });
}

function listen(server: Server, socketPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(socketPath);
  });
}

export async function startAlphaBackendServer(
  options: AlphaBackendServerOptions = {},
): Promise<AlphaBackendServer> {
  const socketPath = options.socketPath ?? DEFAULT_ALPHA_BACKEND_SOCKET;
  const socketMode = options.socketMode ?? 0o660;
  if (process.platform !== "win32") {
    mkdirSync(dirname(socketPath), { recursive: true, mode: 0o750 });
  }
  removeStaleSocket(socketPath);

  const ownsRuntime = options.runtime === undefined;
  const runtime = options.runtime ?? new AetherRuntime(options.runtimeOptions);
  const dispatcher = new AlphaIpcDispatcher(runtime);
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    connectionHandler(socket, dispatcher);
  });
  server.maxConnections = MAX_CONNECTIONS;
  try {
    await listen(server, socketPath);
    if (process.platform !== "win32") chmodSync(socketPath, socketMode);
  } catch (error) {
    if (ownsRuntime) await runtime.shutdown();
    removeOwnedSocket(socketPath);
    throw error;
  }

  let closed = false;
  return {
    socketPath,
    runtime,
    async close() {
      if (closed) return;
      closed = true;
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      removeOwnedSocket(socketPath);
      if (ownsRuntime) await runtime.shutdown();
    },
  };
}
