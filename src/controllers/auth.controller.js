/** Admin sign-in, session refresh, password change and reset. No public registration. */
import { env, smtpConfigured } from "../config/env.js";
import { ROLES } from "../constants/roles.js";
import { AdminUser } from "../models/index.js";
import { logActivity } from "../services/activity.js";
import {
  authenticate,
  clearRefreshCookie,
  createSession,
  hashPassword,
  passwordProblem,
  randomToken,
  REFRESH_COOKIE,
  revokeAllSessions,
  revokeSession,
  rotateSession,
  setRefreshCookie,
  sha256,
  signAccessToken,
  verifyPassword,
} from "../services/auth.js";
import { escapeHtml, sendEmail } from "../services/notify.js";
import { badRequest, ok, unauthorized, validationError } from "../utils/http.js";

export function userView(u) {
  return {
    id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    roleLabel: ROLES[u.role]?.label,
    permissions: ROLES[u.role]?.permissions || [],
    active: u.active,
    mustChangePassword: Boolean(u.mustChangePassword),
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

async function issue(res, user, req) {
  const { token, expiresAt } = await createSession(user, req);
  setRefreshCookie(res, token, expiresAt);
  return { accessToken: signAccessToken(user), user: userView(user) };
}

export const login = async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw validationError([...(!email ? [{ path: "email", message: "Please enter your email." }] : []), ...(!password ? [{ path: "password", message: "Please enter your password." }] : [])]);
  let user;
  try {
    user = await authenticate(String(email), String(password));
  } catch (err) {
    await logActivity({ ip: req.ip }, "sign-in failed", { resource: "auth", summary: `Failed sign-in for ${String(email).slice(0, 80)}` });
    throw err;
  }
  req.user = user;
  await logActivity(req, "signed in", { resource: "auth" });
  ok(res, await issue(res, user, req), { message: "Signed in." });
};

export const refresh = async (req, res) => {
  try {
    const { user, token, expiresAt } = await rotateSession(req.cookies?.[REFRESH_COOKIE], req);
    setRefreshCookie(res, token, expiresAt);
    ok(res, { accessToken: signAccessToken(user), user: userView(user) });
  } catch (err) {
    clearRefreshCookie(res);
    throw err;
  }
};

export const logout = async (req, res) => {
  await revokeSession(req.cookies?.[REFRESH_COOKIE]);
  clearRefreshCookie(res);
  ok(res, null, { message: "Signed out." });
};

export const me = async (req, res) => ok(res, userView(req.user));

export const changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const user = await AdminUser.findById(req.user._id).select("+passwordHash");
  if (!user || !(await verifyPassword(String(currentPassword || ""), user.passwordHash))) {
    throw validationError([{ path: "currentPassword", message: "Your current password isn't correct." }]);
  }
  const p = passwordProblem(newPassword);
  if (p) throw validationError([{ path: "newPassword", message: p }]);
  if (newPassword === currentPassword) throw validationError([{ path: "newPassword", message: "Please choose a password different from the current one." }]);
  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = false;
  user.passwordChangedAt = new Date();
  await user.save();
  // Sign out every other device, then give this one a fresh session.
  await revokeAllSessions(user._id);
  const fresh = await AdminUser.findById(user._id);
  req.user = fresh;
  await logActivity(req, "changed password", { resource: "auth" });
  ok(res, await issue(res, fresh, req), { message: "Password changed. Other devices have been signed out." });
};

const RESET_MSG = "If that email belongs to a Swastam Studio account, a reset link has been sent to it.";

export const forgotPassword = async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!smtpConfigured) {
    return ok(res, { emailConfigured: false }, { message: "Email isn't set up for this website yet. Please ask your Super Admin to reset your password from Users." });
  }
  const user = email ? await AdminUser.findOne({ email, active: true }) : null;
  if (user) {
    const token = randomToken(32);
    user.resetTokenHash = sha256(token);
    user.resetTokenExpires = new Date(Date.now() + 60 * 60e3);
    await user.save();
    const link = `${env.ADMIN_URL}/reset-password?token=${encodeURIComponent(token)}`;
    await sendEmail({
      to: user.email,
      subject: "Reset your Swastam Studio password",
      text: `Hello ${user.name},\n\nUse this link within one hour to choose a new password:\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
      html: `<p>Hello ${escapeHtml(user.name)},</p><p>Use this link within one hour to choose a new password:</p><p><a href="${escapeHtml(link)}">Reset my password</a></p><p>If you didn't ask for this, you can ignore this email.</p>`,
    });
  }
  ok(res, { emailConfigured: true }, { message: RESET_MSG });
};

export const resetPassword = async (req, res) => {
  const { token, newPassword } = req.body || {};
  if (typeof token !== "string" || token.length < 20) throw badRequest("This reset link isn't valid. Please request a new one.");
  const user = await AdminUser.findOne({ resetTokenHash: sha256(token), resetTokenExpires: { $gt: new Date() }, active: true }).select("+resetTokenHash +resetTokenExpires");
  if (!user) throw unauthorized("This reset link has expired or was already used. Please request a new one.");
  const p = passwordProblem(newPassword);
  if (p) throw validationError([{ path: "newPassword", message: p }]);
  user.passwordHash = await hashPassword(newPassword);
  user.resetTokenHash = undefined;
  user.resetTokenExpires = undefined;
  user.mustChangePassword = false;
  user.passwordChangedAt = new Date();
  user.failedLogins = 0;
  user.lockUntil = undefined;
  await user.save();
  await revokeAllSessions(user._id);
  req.user = user;
  await logActivity(req, "reset password", { resource: "auth" });
  ok(res, null, { message: "Your password has been changed. Please sign in." });
};
