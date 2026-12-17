export const config = {
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: process.env.JWT_SECRET ?? "dev-only-secret-change-me",
  // Shared secret between the app and the local engine. Leave unset in development.
  engineToken: process.env.ENGINE_TOKEN || undefined,
  dbPath: process.env.DATABASE_PATH ?? "./data/harmonystream.db",
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173,http://localhost",
  audioCacheDir: process.env.AUDIO_CACHE_DIR ?? "./data/audio",
  audioCacheMb: Number(process.env.AUDIO_CACHE_MB ?? 1024),
  // JavaScript runtime yt-dlp uses to solve YouTube challenges. Node is always present because this server runs on it.
  ytJsRuntime: process.env.YTDLP_JS_RUNTIME ?? "node",
  ytCookies: process.env.YTDLP_COOKIES || undefined,
  isProd: process.env.NODE_ENV === "production",
};

if (config.isProd && config.jwtSecret === "dev-only-secret-change-me") {
  throw new Error("JWT_SECRET must be set in production");
}
