/** Dashboard, analytics, activity log, notifications and system status. */
import mongoose from "mongoose";
import { cloudinaryConfigured, env, mediaDriver, smtpConfigured } from "../config/env.js";
import { can, ROLES } from "../constants/roles.js";
import { dbState } from "../config/db.js";
import { ActivityLog, Notification } from "../models/index.js";
import { logActivity } from "../services/activity.js";
import { analytics as analyticsData, dashboard as dashboardData } from "../services/dashboard.js";
import { triggerDeployHook } from "../services/deploy.js";
import { escapeRegex, ok, pageMeta, pageParams } from "../utils/http.js";

export const dashboard = async (req, res) => {
  res.set("Cache-Control", "no-store");
  ok(res, await dashboardData(req.user));
};

export const analytics = async (req, res) => {
  res.set("Cache-Control", "no-store");
  ok(res, await analyticsData(req.user, Number(req.query.days) || 30));
};

export const activity = async (req, res) => {
  const p = pageParams(req.query, { defLimit: 50, maxLimit: 200 });
  const q = {};
  if (mongoose.isValidObjectId(req.query.user)) q.user = req.query.user;
  if (req.query.resource) q.resource = String(req.query.resource);
  if (req.query.q) q.summary = new RegExp(escapeRegex(String(req.query.q).slice(0, 80)), "i");
  const [total, items] = await Promise.all([ActivityLog.countDocuments(q), ActivityLog.find(q).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean()]);
  ok(
    res,
    items.map((a) => ({ id: String(a._id), userName: a.userName, action: a.action, resource: a.resource, resourceId: a.resourceId, summary: a.summary, createdAt: a.createdAt })),
    { meta: pageMeta(total, p) }
  );
};

/** Notifications visible to this user: addressed to them, or to a permission they have. */
function notificationQuery(user) {
  const perms = ROLES[user.role]?.permissions || [];
  return { $or: [{ user: user._id }, { user: null, permission: { $in: perms } }] };
}

export const notifications = async (req, res) => {
  res.set("Cache-Control", "no-store");
  const q = notificationQuery(req.user);
  const [items, unread] = await Promise.all([
    Notification.find(q).sort({ createdAt: -1 }).limit(Math.min(100, Number(req.query.limit) || 30)).lean(),
    Notification.countDocuments({ ...q, readBy: { $ne: req.user._id } }),
  ]);
  ok(
    res,
    items.map((n) => ({ id: String(n._id), type: n.type, title: n.title, body: n.body, link: n.link, read: (n.readBy || []).some((u) => String(u) === String(req.user._id)), createdAt: n.createdAt })),
    { meta: { unread } }
  );
};

export const markRead = async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => mongoose.isValidObjectId(x)) : null;
  const q = { ...notificationQuery(req.user), ...(ids ? { _id: { $in: ids } } : {}) };
  await Notification.updateMany(q, { $addToSet: { readBy: req.user._id } });
  ok(res, null, { message: "Marked as read." });
};

/** What is (and isn't) configured — shown on the Settings screen. Never includes secret values. */
export const system = async (req, res) => {
  ok(res, {
    database: dbState(),
    media: { driver: mediaDriver(), cloudinaryConfigured },
    email: { configured: smtpConfigured, leadRecipients: can(req.user, "settings") ? env.LEAD_NOTIFY_EMAILS.length : undefined },
    deployHook: Boolean(env.DEPLOY_HOOK_URL),
    legacySheet: Boolean(env.LEGACY_SHEET_URL),
    siteUrl: env.SITE_URL,
    environment: env.NODE_ENV,
  });
};

export const rebuild = async (req, res) => {
  if (!env.DEPLOY_HOOK_URL) return ok(res, { triggered: false }, { message: "Automatic website rebuilds aren't set up. Content changes still appear on the website within a minute." });
  triggerDeployHook("manual", 1000);
  await logActivity(req, "requested rebuild", { resource: "system" });
  ok(res, { triggered: true }, { message: "Rebuild requested. Search-engine copies of pages refresh in a few minutes." });
};
