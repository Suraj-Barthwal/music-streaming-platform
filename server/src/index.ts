import { buildApp } from "./app.js";
import { config } from "./config.js";
import { openDb } from "./db.js";
import { YtDlpSource } from "./yt.js";

const source = new YtDlpSource({ python: config.python, node: config.jsRuntime, cookies: config.ytCookies, cacheDir: config.audioCacheDir, cacheMb: config.audioCacheMb });
const app = await buildApp({ db: openDb(config.dbPath), source, logger: true });
await app.listen({ port: config.port, host: process.env.HOST ?? "0.0.0.0" });

let leaving = false;
const leave = () => {
  if (leaving) return;
  leaving = true;
  source.close();
  setTimeout(() => process.exit(0), 1_000).unref();
  app.server.closeAllConnections();
  void app.close().then(() => process.exit(0));
};
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, leave);
// The desktop app holds this end open. If the app goes away in any way, even a crash, so does the server.
if (process.env.EXIT_WITH_PARENT) process.stdin.on("end", leave).on("error", leave).resume();
