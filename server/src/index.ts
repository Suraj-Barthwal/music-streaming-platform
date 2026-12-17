import { buildApp } from "./app.js";
import { config } from "./config.js";
import { openDb } from "./db.js";
import { YtDlpSource } from "./yt.js";

const app = await buildApp({ db: openDb(config.dbPath), source: new YtDlpSource({ cookiesPath: config.ytCookies, jsRuntime: config.ytJsRuntime || undefined, cacheDir: config.audioCacheDir, cacheMb: config.audioCacheMb }), logger: true });
await app.listen({ port: config.port, host: process.env.HOST ?? "0.0.0.0" });

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    await app.close();
    process.exit(0);
  });
}
