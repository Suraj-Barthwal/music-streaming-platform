export const config = {
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: process.env.JWT_SECRET ?? "dev-only-secret-change-me",
  // Shared secret between the app and the local engine. Leave unset in development.
  engineToken: process.env.ENGINE_TOKEN || undefined,
  dbPath: process.env.DATABASE_PATH ?? "./data/harmonystream.db",
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173,http://localhost",
  audioCacheDir: process.env.AUDIO_CACHE_DIR ?? "./data/audio",
  audioCacheMb: Number(process.env.AUDIO_CACHE_MB ?? 1024),
  // Requests per minute from one address. The desktop app raises it: there is one user, and an import searches a lot.
  rateLimit: Number(process.env.RATE_LIMIT ?? 600),
  // The Python that has yt-dlp. The desktop app brings its own.
  python: process.env.YTDLP_PYTHON || "python",
  // Runs YouTube's JavaScript challenges when the fast method fails. This server's own Node by default.
  jsRuntime: process.env.YTDLP_JS_PATH || process.execPath,
  ytCookies: process.env.YTDLP_COOKIES || undefined,
  isProd: process.env.NODE_ENV === "production",
};

if (config.isProd && config.jwtSecret === "dev-only-secret-change-me") {
  throw new Error("JWT_SECRET must be set in production");
}
