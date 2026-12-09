import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { allowedOrigins, env } from "../config/env.js";
import { ApiError, forbidden } from "../utils/http.js";

/** Removes keys that could be MongoDB operators ($gt, $where…) or path tricks (a.b) from input. */
export function stripDangerousKeys(value, depth = 0) {
  if (depth > 20) return undefined;
  if (Array.isArray(value)) return value.map((v) => stripDangerousKeys(v, depth + 1));
  if (value && typeof value === "object" && !(value instanceof Date) && !Buffer.isBuffer(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith("$") || k.includes(".") || k === "__proto__" || k === "constructor" || k === "prototype") continue;
      out[k] = stripDangerousKeys(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function sanitizeInput(req, _res, next) {
  if (req.body && typeof req.body === "object") req.body = stripDangerousKeys(req.body);
  const q = stripDangerousKeys({ ...req.query });
  // Query values are flattened to strings: filters never receive objects.
  for (const [k, v] of Object.entries(q)) q[k] = Array.isArray(v) ? String(v[0] ?? "") : typeof v === "object" ? "" : v;
  Object.defineProperty(req, "query", { value: q, writable: true, configurable: true, enumerable: true });
  next();
}

/**
 * CSRF guard for cookie-authenticated endpoints (refresh / logout): requires a
 * custom header (which forces a CORS pre-flight) and an allowed Origin.
 */
export function requireAdminOrigin(req, _res, next) {
  if (req.get("x-swastam-admin") !== "1") return next(forbidden("Missing admin request header."));
  const origin = req.get("origin");
  if (origin && !allowedOrigins().includes(origin.replace(/\/$/, ""))) return next(forbidden("Request from an unknown website."));
  next();
}

const limiter = (opts) =>
  rateLimit({
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => env.isTest && !process.env.TEST_RATE_LIMIT,
    handler: (_req, _res, next, options) => next(new ApiError(429, options.message, { code: "RATE_LIMITED" })),
    ...opts,
  });

export const loginLimiter = limiter({ windowMs: 15 * 60e3, limit: 10, message: "Too many sign-in attempts. Please wait 15 minutes and try again.", keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.email || "").toLowerCase().slice(0, 160)}` });
export const passwordResetLimiter = limiter({ windowMs: 60 * 60e3, limit: 5, message: "Too many reset requests. Please try again later." });
export const leadLimiter = limiter({ windowMs: 10 * 60e3, limit: 8, message: "We've received several enquiries from you already. Please call or WhatsApp us if it's urgent." });
export const eventLimiter = limiter({ windowMs: 60e3, limit: 30, message: "Too many requests." });
export const apiLimiter = limiter({ windowMs: 60e3, limit: 600, message: "Too many requests. Please slow down." });
export const uploadLimiter = limiter({ windowMs: 10 * 60e3, limit: 200, message: "Too many uploads at once. Please wait a moment." });
