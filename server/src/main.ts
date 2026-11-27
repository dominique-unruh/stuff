import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import { loadConfig } from "./config.ts";
import { buildApp } from "./app.ts";

const config = loadConfig();
await mkdir(config.dbRoot, { recursive: true });
const app = await buildApp(config, { clientDir: join(import.meta.dirname, "../../dist/client") });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // Stop accepting new requests, but let running ones (e.g., saves) finish.
    app.log.info(`${signal} received, shutting down`);
    app.close().then(() => process.exit(0), () => process.exit(1));
  });
}

await app.listen({ port: config.port, host: config.host });
app.log.info(`Stuff server running: http://localhost:${config.port}${config.context}/ (DB: ${config.dbRoot})`);
