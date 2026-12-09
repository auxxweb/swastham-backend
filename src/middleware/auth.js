import { can } from "../constants/roles.js";
import { AdminUser } from "../models/index.js";
import { verifyAccessToken } from "../services/auth.js";
import { forbidden, unauthorized } from "../utils/http.js";

/** Requires a valid access token; loads the user fresh so deactivation is immediate. */
export async function requireAuth(req, _res, next) {
  try {
    const h = req.get("authorization") || "";
    const token = h.startsWith("Bearer ") ? h.slice(7) : null;
    if (!token) throw unauthorized();
    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw unauthorized("Your session has expired. Please sign in again.");
    }
    const user = await AdminUser.findById(payload.sub).lean();
    if (!user || !user.active || user.tokenVersion !== payload.tv) throw unauthorized("Your session has ended. Please sign in again.");
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/** Requires one of the given permissions (see constants/roles.js). */
export const requirePermission =
  (...perms) =>
  (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!perms.some((p) => can(req.user, p))) return next(forbidden());
    next();
  };

/** Blocks everything except changing the password until a forced change is done. */
export function requirePasswordFresh(req, _res, next) {
  if (req.user?.mustChangePassword) return next(forbidden("Please set a new password before continuing."));
  next();
}
