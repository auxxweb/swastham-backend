/**
 * Environment configuration. Values come from process.env (or backend/.env,
 * loaded here when present). Secrets are never logged.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const envFile = path.join(root, ".env");
if (fs.existsSync(envFile) && !process.env.SWASTAM_SKIP_ENV_FILE) {
  try {
    process.loadEnvFile(envFile);
  } catch (err) {
    console.error(`[config] Could not read backend/.env: ${err.message}`);
  }
}

const str = (k, d = "") => (process.env[k] ?? d).toString().trim();
const int = (k, d) => {
  const n = Number.parseInt(process.env[k] ?? "", 10);
  return Number.isFinite(n) ? n : d;
};
const list = (k) =>
  str(k)
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean);

const NODE_ENV = str("NODE_ENV", "development");
const isProd = NODE_ENV === "production";
const isTest = NODE_ENV === "test";

export const env = {
  root,
  NODE_ENV,
  isProd,
  isTest,
  PORT: int("PORT", 4000),
  CLIENT_URL: str("CLIENT_URL", "http://localhost:5173").replace(/\/$/, ""),
  ADMIN_URL: str("ADMIN_URL", "http://localhost:5174").replace(/\/$/, ""),
  API_BASE_URL: str("API_BASE_URL", `http://localhost:${int("PORT", 4000)}`).replace(/\/$/, ""),
  /** Extra allowed CORS origins (comma separated), e.g. a staging site. */
  EXTRA_ORIGINS: list("CORS_EXTRA_ORIGINS"),
  /** Public site origin used for canonical URLs and the sitemap. */
  SITE_URL: str("SITE_URL", "https://swastaminteriors.com").replace(/\/$/, ""),

  MONGODB_URI: str("MONGODB_URI"),
  MONGODB_DB: str("MONGODB_DB", "swastam"),

  CLOUDINARY_CLOUD_NAME: str("CLOUDINARY_CLOUD_NAME"),
  CLOUDINARY_API_KEY: str("CLOUDINARY_API_KEY"),
  CLOUDINARY_API_SECRET: str("CLOUDINARY_API_SECRET"),
  CLOUDINARY_ROOT_FOLDER: str("CLOUDINARY_ROOT_FOLDER", "swastam"),
  /** "cloudinary" (default when configured) or "local" (development only). */
  MEDIA_DRIVER: str("MEDIA_DRIVER"),
  MAX_UPLOAD_MB: int("MAX_UPLOAD_MB", 15),

  JWT_ACCESS_SECRET: str("JWT_ACCESS_SECRET"),
  JWT_REFRESH_SECRET: str("JWT_REFRESH_SECRET"),
  COOKIE_SECRET: str("COOKIE_SECRET"),
  ACCESS_TOKEN_TTL: str("ACCESS_TOKEN_TTL", "15m"),
  REFRESH_TOKEN_DAYS: int("REFRESH_TOKEN_DAYS", 14),
  /** lax (same-site sub-domains) or none (admin on a different site; requires HTTPS). */
  COOKIE_SAMESITE: str("COOKIE_SAMESITE", "lax"),
  COOKIE_DOMAIN: str("COOKIE_DOMAIN"),

  SMTP_HOST: str("SMTP_HOST"),
  SMTP_PORT: int("SMTP_PORT", 587),
  SMTP_USER: str("SMTP_USER"),
  SMTP_PASSWORD: str("SMTP_PASSWORD"),
  SMTP_FROM: str("SMTP_FROM"),
  /** Fallback recipients for new-lead emails (comma separated). */
  LEAD_NOTIFY_EMAILS: list("LEAD_NOTIFY_EMAILS"),

  INITIAL_ADMIN_EMAIL: str("INITIAL_ADMIN_EMAIL"),
  INITIAL_ADMIN_PASSWORD: str("INITIAL_ADMIN_PASSWORD"),
  INITIAL_ADMIN_NAME: str("INITIAL_ADMIN_NAME", "Swastam Admin"),

  /** Optional: called (POST) after publishing so the static site can re-prerender. */
  DEPLOY_HOOK_URL: str("DEPLOY_HOOK_URL"),
  DEPLOY_HOOK_TOKEN: str("DEPLOY_HOOK_TOKEN"),
  /** Optional: forward new leads to the legacy Google Apps Script sheet as a backup copy. */
  LEGACY_SHEET_URL: str("LEGACY_SHEET_URL"),

  TRUST_PROXY: int("TRUST_PROXY", 1),
  LOG_LEVEL: str("LOG_LEVEL", isProd ? "info" : "debug"),
};

export const cloudinaryConfigured = Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);
export const smtpConfigured = Boolean(env.SMTP_HOST && env.SMTP_FROM);

export function mediaDriver() {
  if (env.MEDIA_DRIVER === "local") return "local";
  if (env.MEDIA_DRIVER === "cloudinary") return "cloudinary";
  return cloudinaryConfigured ? "cloudinary" : "local";
}

/** Allowed browser origins for CORS (public site + admin + extras). */
export function allowedOrigins() {
  // Browsers send only the origin (scheme://host:port), so addresses with a path
  // (e.g. https://auxxweb.github.io/swastham-adminpanel) are reduced to their origin.
  const toOrigin = (u) => {
    try {
      return new URL(u).origin;
    } catch {
      return "";
    }
  };
  const o = new Set([env.CLIENT_URL, env.ADMIN_URL, ...env.EXTRA_ORIGINS].map(toOrigin));
  try {
    const site = new URL(env.SITE_URL);
    o.add(site.origin);
    if (!site.hostname.startsWith("www.")) o.add(`${site.protocol}//www.${site.host}`);
  } catch {
    /* ignore */
  }
  return [...o].filter(Boolean);
}

/** Fails fast in production when required secrets are missing or weak. */
export function assertProductionConfig() {
  const problems = [];
  if (!env.MONGODB_URI) problems.push("MONGODB_URI is not set");
  for (const k of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "COOKIE_SECRET"]) {
    if (env[k].length < 32) problems.push(`${k} must be at least 32 characters`);
  }
  if (env.isProd && mediaDriver() === "local") {
    problems.push("Cloudinary is not configured (CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET)");
  }
  return problems;
}

/** Development-only secrets so the API can start without a .env; never used in production. */
export function devSecretsIfMissing() {
  if (env.isProd) return;
  for (const k of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "COOKIE_SECRET"]) {
    if (!env[k]) env[k] = `dev-only-${k.toLowerCase()}-not-for-production-use-0000`;
  }
}
