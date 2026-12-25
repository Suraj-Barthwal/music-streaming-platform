import Fastify, { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { ZodError } from "zod";
import { config } from "./config.js";
import type { DB } from "./db.js";
import type { MusicSource } from "./yt.js";
import { musicRoutes } from "./routes/music.js";

declare module "fastify" {
  interface FastifyInstance {
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    db: DB;
    source: MusicSource;
  }
}
declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string; typ: "access" | "stream"; vid?: string };
    user: { sub: string; typ: "access" | "stream"; vid?: string };
  }
}

export async function buildApp(deps: { db: DB; source: MusicSource; logger?: boolean }): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false, trustProxy: true });
  app.decorate("db", deps.db);
  app.decorate("source", deps.source);

  await app.register(helmet, {
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https:"],
        fontSrc: ["'self'", "data:", "https:"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        mediaSrc: ["'self'", "blob:", "data:"],
        connectSrc: ["'self'", "https://*.supabase.co", "wss://*.supabase.co"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'self'"],
      },
    },
  });
  await app.register(cors, { origin: config.corsOrigin.split(","), methods: ["GET", "POST", "PUT", "PATCH", "DELETE"] });
  await app.register(rateLimit, { max: config.rateLimit, timeWindow: "1 minute" });
  await app.register(jwt, { secret: config.jwtSecret });

  // The engine has no user accounts any more (they live in Supabase). When ENGINE_TOKEN is set, callers must send it.
  // Stream tickets for <audio> are checked inside the stream route instead.
  app.decorate("authenticate", async (req: FastifyRequest, reply: FastifyReply) => {
    if (config.engineToken && req.headers["x-engine-token"] !== config.engineToken) {
      reply.code(401).send({ error: "Unauthorized" });
    }
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: "Invalid request", details: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
    }
    const e = err as { statusCode?: number; message: string };
    const status = e.statusCode ?? 500;
    if (status >= 500) app.log.error(err);
    reply.code(status).send({ error: status >= 500 ? "Internal server error" : e.message });
  });

  app.get("/api/health", async () => ({ status: "ok" }));
  await app.register(musicRoutes, { prefix: "/api" });

  // Serve the built web app (single-container deployments). Unknown non-API paths fall back to index.html.
  const webRoot = resolve(process.env.WEB_DIST ?? "../web/dist");
  if (existsSync(webRoot)) {
    await app.register(fastifyStatic, { root: webRoot, wildcard: false });
    app.get("/*", (req, reply) => (req.url.startsWith("/api/") ? reply.code(404).send({ error: "Not found" }) : reply.sendFile("index.html")));
  }
  return app;
}
