import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import { AIError, createGateway } from "../shared/gateway.js";

export interface ServerOptions {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  origin?: string;
  accessToken?: string;
  maxRequestUsd?: number;
  dailyBudgetUsd?: number;
  fetcher?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  staticDir?: string;
  rateMax?: number;
}
export function createApp(options: ServerOptions = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "blob:"],
          mediaSrc: ["'self'", "blob:"],
          connectSrc: ["'self'"],
          workerSrc: ["'self'"],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  const gateway = createGateway(options);
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Permissions-Policy", "microphone=(self), camera=()");
    next();
  });
  app.use("/api", (req, res, next) => {
    const allowed = new Set([
      options.origin ?? "http://127.0.0.1:5173",
      "http://127.0.0.1:3001",
      "http://127.0.0.1:4173",
    ]);
    const origin = req.get("origin");
    const host = req.get("host") ?? "";
    if (
      (origin && !allowed.has(origin)) ||
      req.get("sec-fetch-site") === "cross-site" ||
      (!options.accessToken && !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))
    ) {
      res.status(403).json({ error: "Запрос с этого сайта запрещён." });
      return;
    }
    if (options.accessToken) {
      const received = Buffer.from(req.get("x-app-token") ?? "");
      const expected = Buffer.from(options.accessToken);
      if (
        received.length !== expected.length ||
        !timingSafeEqual(received, expected)
      ) {
        res
          .status(401)
          .json({ error: "Нужен токен доступа к серверу из настроек." });
        return;
      }
    }
    next();
  });
  app.use(
    "/api",
    rateLimit({
      windowMs: 60000,
      limit: options.rateMax ?? 40,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: "Слишком много запросов к серверу. Подождите минуту." },
    }),
  );
  app.use("/api", express.json({ limit: "64kb", strict: true }));
  const key = (req: express.Request) => {
    const personal = req.get("x-openrouter-key");
    if (personal && !/^[\x21-\x7e]{10,256}$/.test(personal))
      throw new AIError(400, "Неверный формат ключа.");
    return personal || options.apiKey || "";
  };
  app.get("/api/config", (_req, res) =>
    res.json({
      configured: !!options.apiKey,
      model: options.model ?? "",
      maxRequestUsd: options.maxRequestUsd ?? 0.05,
      dailyBudgetUsd: options.dailyBudgetUsd ?? 1,
    }),
  );
  app.get("/api/models", async (req, res, next) => {
    try {
      res.json({ models: await gateway.models(key(req)) });
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/key-usage", async (req, res, next) => {
    try {
      res.json(await gateway.keyUsage(key(req)));
    } catch (error) {
      next(error);
    }
  });
  app.post("/api/ai", async (req, res, next) => {
    const control = new AbortController();
    const disconnect = () => {
      if (!res.writableFinished) control.abort();
    };
    res.on("close", disconnect);
    try {
      if (!req.is("application/json"))
        throw new AIError(415, "Ожидается JSON.");
      res.json(
        await gateway.complete(
          req.body,
          key(req),
          options.model,
          control.signal,
        ),
      );
    } catch (error) {
      if (!res.destroyed) next(error);
    } finally {
      res.off("close", disconnect);
    }
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API-маршрут не найден." });
  });
  if (options.staticDir) {
    app.use(express.static(resolve(options.staticDir)));
    app.get("/{*path}", (_req, res) =>
      res.sendFile(resolve(options.staticDir!, "index.html")),
    );
  }
  app.use(
    (
      error: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (error instanceof AIError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      const status = (error as { status?: number })?.status;
      res.status(status === 413 ? 413 : status === 400 ? 400 : 500).json({
        error:
          status === 413
            ? "Диалог слишком большой."
            : status === 400
              ? "Некорректный JSON."
              : "Внутренняя ошибка сервера. Попробуйте автономный режим.",
      });
    },
  );
  return app;
}
