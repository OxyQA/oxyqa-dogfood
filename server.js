// Local server for development and the offline tests: `node server.js` (PORT, default 3000).
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { createHandler, loadAppConfig } from "./lib/app.js";

/**
 * Starts the app on 127.0.0.1. `config` defaults to the committed bugs.json/site.json.
 * @param {{ port?: number, config?: { bugs: Record<string, boolean>, site: { tagline: string } } }} [options]
 */
export async function startServer(options = {}) {
  const handle = createHandler(options.config ?? loadAppConfig());
  const server = createServer((req, res) => void handle(req, res));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => resolve(undefined));
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve, reject) => {
      server.closeAllConnections();
      server.close((err) => (err ? reject(err) : resolve(undefined)));
    }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadAppConfig();
  for (const warning of config.warnings) console.warn(`[dogfood] ${warning}`);
  const app = await startServer({ port: Number(process.argv[2] ?? 3000), config });
  console.log(`dogfood target app on ${app.url} — bugs on: ${Object.entries(config.bugs).filter(([, on]) => on).map(([name]) => name).join(", ") || "none"}`);
}
