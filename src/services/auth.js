/**
 * Authentication: bcrypt password hashes, short-lived JWT access tokens and
 * rotating refresh tokens (random, stored only as SHA-256 hashes, delivered in
 * an HttpOnly cookie). Reusing an old refresh token revokes its whole family.
 */
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { AdminUser, Session } from "../models/index.js";
import { unauthorized } from "../utils/http.js";

export const REFRESH_COOKIE = "swastam_rt";
const BCRYPT_ROUNDS = 12;
const MAX_FAILED = 8;
const LOCK_MINUTES = 15;
let dummyHash = null;

export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 48) => crypto.randomBytes(bytes).toString("base64url");

export function hashPassword(pw) {
  return bcrypt.hash(pw, BCRYPT_ROUNDS);
}

export function verifyPassword(pw, hash) {
  return bcrypt.compare(pw, hash);
}

/** Password policy: at least 10 characters with a letter and a number. */
export function passwordProblem(pw) {
  if (typeof pw !== "string" || pw.length < 10) return "Use at least 10 characters.";
  if (pw.length > 128) return "Use 128 characters or fewer.";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Include at least one letter and one number.";
  return null;
}

export function signAccessToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role, tv: user.tokenVersion }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.ACCESS_TOKEN_TTL,
    issuer: "swastam-api",
    audience: "swastam-admin",
  });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, { issuer: "swastam-api", audience: "swastam-admin" });
}

/** Signed, short-lived token for previewing drafts on the public website. */
export function signPreviewToken(payload, ttl = "30m") {
  return jwt.sign({ ...payload, kind: "preview" }, env.JWT_REFRESH_SECRET, { expiresIn: ttl, issuer: "swastam-api", audience: "swastam-preview" });
}

export function verifyPreviewToken(token) {
  const p = jwt.verify(token, env.JWT_REFRESH_SECRET, { issuer: "swastam-api", audience: "swastam-preview" });
  if (p.kind !== "preview") throw new Error("wrong token kind");
  return p;
}

export async function createSession(user, req, family = randomToken(12)) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 864e5);
  await Session.create({
    user: user._id,
    tokenHash: sha256(token),
    family,
    expiresAt,
    userAgent: String(req.get("user-agent") || "").slice(0, 200),
    ip: req.ip,
  });
  return { token, expiresAt };
}

export function setRefreshCookie(res, token, expiresAt) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: env.isProd || env.COOKIE_SAMESITE === "none",
    sameSite: env.COOKIE_SAMESITE === "none" ? "none" : env.COOKIE_SAMESITE === "strict" ? "strict" : "lax",
    path: "/api/v1/admin/auth",
    expires: expiresAt,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  });
}

export function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE, {
    path: "/api/v1/admin/auth",
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  });
}

/** Rotates a refresh token. Throws 401 when invalid; revokes the family on reuse. */
export async function rotateSession(token, req) {
  if (!token || typeof token !== "string") throw unauthorized("Your session has ended. Please sign in again.");
  const session = await Session.findOne({ tokenHash: sha256(token) });
  if (!session) throw unauthorized("Your session has ended. Please sign in again.");
  if (session.revokedAt) {
    // A rotated token was used again: possible theft — end every session in the family.
    await Session.updateMany({ family: session.family, revokedAt: null }, { revokedAt: new Date() });
    throw unauthorized("Your session has ended. Please sign in again.");
  }
  if (session.expiresAt < new Date()) throw unauthorized("Your session has expired. Please sign in again.");
  const user = await AdminUser.findById(session.user);
  if (!user || !user.active) {
    session.revokedAt = new Date();
    await session.save();
    throw unauthorized("This account is no longer active.");
  }
  const next = await createSession(user, req, session.family);
  session.revokedAt = new Date();
  session.replacedBy = sha256(next.token);
  await session.save();
  return { user, ...next };
}

export async function revokeSession(token) {
  if (!token) return;
  await Session.updateOne({ tokenHash: sha256(token), revokedAt: null }, { revokedAt: new Date() });
}

export async function revokeAllSessions(userId) {
  await Session.updateMany({ user: userId, revokedAt: null }, { revokedAt: new Date() });
  await AdminUser.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
}

/** Checks credentials with lockout after repeated failures. Returns the user or throws 401. */
export async function authenticate(email, password) {
  const generic = unauthorized("That email and password don't match. Please try again.");
  if (typeof email !== "string" || typeof password !== "string") throw generic;
  const user = await AdminUser.findOne({ email: email.trim().toLowerCase() }).select("+passwordHash");
  if (!user) {
    dummyHash ??= await bcrypt.hash(randomToken(16), BCRYPT_ROUNDS);
    await bcrypt.compare(password, dummyHash); // equalise timing with a real check
    throw generic;
  }
  if (user.lockUntil && user.lockUntil > new Date()) {
    throw unauthorized("Too many attempts. Please wait a few minutes and try again.");
  }
  const okPw = await verifyPassword(password, user.passwordHash);
  if (!okPw) {
    user.failedLogins = (user.failedLogins || 0) + 1;
    if (user.failedLogins >= MAX_FAILED) {
      user.lockUntil = new Date(Date.now() + LOCK_MINUTES * 60e3);
      user.failedLogins = 0;
    }
    await user.save();
    throw generic;
  }
  if (!user.active) throw unauthorized("This account has been switched off. Please contact your administrator.");
  user.failedLogins = 0;
  user.lockUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();
  return user;
}
