import { buildServer } from "./server.js";

const app = await buildServer({ logger: true, serveStatic: true });
const { host, port, productName } = app.aetherRuntime.config;

const shutdown = async (signal: string): Promise<void> => {
  app.log.info(
    { signal, product: productName },
    "AI-native kernel shutting down",
  );
  await app.close();
  process.exitCode = 0;
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await app.listen({ host, port });
  app.log.info(
    { host, port, product: app.aetherRuntime.config.productName },
    "AI-native kernel API ready",
  );
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}
