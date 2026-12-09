/**
 * Express application (no network listener here — see server.js — so tests can
 * use it directly).
 */
import path from "node:path";
import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { allowedOrigins, env, mediaDriver } from "./config/env.js";
import { dbState } from "./config/db.js";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";
import { apiLimiter, sanitizeInput } from "./middleware/security.js";
import adminRoutes from "./routes/admin.routes.js";
import publicRoutes from "./routes/public.routes.js";
import { ApiError } from "./utils/http.js";

const started = Date.now();

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);

  app.use(
    helmet({
      // Images served from /uploads (local driver) are shown on the website's own origin.
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    })
  );

  const origins = new Set(allowedOrigins());
  app.use(
    cors({
      origin(origin, cb) {
        if (!origin) return cb(null, true); // server-to-server, curl, same-origin
        const o = origin.replace(/\/$/, "");
        if (origins.has(o)) return cb(null, true);
        // Development convenience: any localhost port (Vite picks a free port).
        if (!env.isProd && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Swastam-Admin"],
      exposedHeaders: ["Content-Disposition"],
      maxAge: 600,
    })
  );
  app.use(compression());
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: false, limit: "200kb" }));
  app.use(cookieParser());
  app.use(sanitizeInput);

  // Health check (used by the host and by the admin's connection indicator).
  app.get("/api/v1/health", (_req, res) => {
    const db = dbState();
    res.set("Cache-Control", "no-store");
    res.status(db === "connected" ? 200 : 503).json({
      success: db === "connected",
      message: db === "connected" ? "OK" : "The database is not connected.",
      data: { status: db === "connected" ? "ok" : "degraded", database: db, uptimeSeconds: Math.round((Date.now() - started) / 1000), media: mediaDriver() },
    });
  });

  // Local media (development driver only). Cloudinary serves media in production.
  if (mediaDriver() === "local") {
    app.use("/uploads", express.static(path.join(env.root, "uploads"), { maxAge: "7d", index: false, dotfiles: "deny" }));
  }

  // Fail fast while the database is unavailable: the website shows its built-in
  // content and the admin shows a clear connection message instead of waiting.
  app.use("/api/v1", (_req, _res, next) => {
    if (mongoose.connection.readyState !== 1) {
      return next(new ApiError(503, "The content service is temporarily unavailable. Please try again in a moment.", { code: "DB_UNAVAILABLE" }));
    }
    next();
  });

  app.use("/api/v1", apiLimiter);
  app.use("/api/v1/public", publicRoutes);
  app.use("/api/v1/admin", adminRoutes);
  app.get("/", (_req, res) => res.json({ success: true, message: "Swastam Interiors API", data: { health: "/api/v1/health" } }));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
