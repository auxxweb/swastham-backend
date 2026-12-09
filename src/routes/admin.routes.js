import { Router } from "express";
import multer from "multer";
import { env } from "../config/env.js";
import * as auth from "../controllers/auth.controller.js";
import * as content from "../controllers/content.controller.js";
import * as leads from "../controllers/leads.controller.js";
import * as media from "../controllers/media.controller.js";
import * as sys from "../controllers/system.controller.js";
import * as users from "../controllers/users.controller.js";
import { requireAuth, requirePasswordFresh, requirePermission } from "../middleware/auth.js";
import { loginLimiter, passwordResetLimiter, requireAdminOrigin, uploadLimiter } from "../middleware/security.js";
import { ah } from "../utils/http.js";

const r = Router();
// Every admin request must come from the admin app (custom header + allowed origin): CSRF protection.
r.use(requireAdminOrigin);
r.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// ── Auth (no public registration) ──────────────────────────────────────────────
r.post("/auth/login", loginLimiter, ah(auth.login));
r.post("/auth/refresh", ah(auth.refresh));
r.post("/auth/logout", ah(auth.logout));
r.post("/auth/forgot-password", passwordResetLimiter, ah(auth.forgotPassword));
r.post("/auth/reset-password", passwordResetLimiter, ah(auth.resetPassword));
r.get("/auth/me", requireAuth, ah(auth.me));
r.post("/auth/change-password", requireAuth, ah(auth.changePassword));

// Everything below needs a signed-in user who has set their own password.
r.use(requireAuth, requirePasswordFresh);

r.get("/dashboard", requirePermission("dashboard"), ah(sys.dashboard));
r.get("/dashboard/analytics", requirePermission("dashboard"), ah(sys.analytics));
r.get("/notifications", ah(sys.notifications));
r.post("/notifications/read", ah(sys.markRead));
r.get("/activity", requirePermission("activity"), ah(sys.activity));
r.get("/system", requirePermission("settings", "content"), ah(sys.system));
r.post("/system/rebuild", requirePermission("content"), ah(sys.rebuild));

// ── Content (schema-driven) ──────────────────────────────────────────────────
r.get("/schemas", requirePermission("content", "settings"), ah(content.schemas));
const one = "/content/:resource/:id";
r.get("/content/:resource", content.resourceGuard, ah(content.list));
r.post("/content/:resource", content.resourceGuard, ah(content.create));
r.post("/content/:resource/reorder", content.resourceGuard, ah(content.reorder));
r.get(one, content.resourceGuard, ah(content.get));
r.put(one, content.resourceGuard, ah(content.save));
r.delete(one, content.resourceGuard, ah(content.remove));
r.post(`${one}/publish`, content.resourceGuard, ah(content.publish));
r.post(`${one}/unpublish`, content.resourceGuard, ah(content.unpublish));
r.post(`${one}/discard`, content.resourceGuard, ah(content.discard));
r.post(`${one}/duplicate`, content.resourceGuard, ah(content.duplicate));
r.post(`${one}/preview-token`, content.resourceGuard, ah(content.previewToken));
r.get(`${one}/versions`, content.resourceGuard, ah(content.versions));
r.post(`${one}/versions/:versionId/restore`, content.resourceGuard, ah(content.restore));

// ── Media library ─────────────────────────────────────────────────────────────
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.MAX_UPLOAD_MB * 4 * 1024 * 1024, files: 30 } });
r.get("/media", requirePermission("media"), ah(media.list));
r.get("/media/folders", requirePermission("media"), ah(media.folders));
r.post("/media", requirePermission("media"), uploadLimiter, upload.array("files", 30), ah(media.upload));
r.get("/media/:id", requirePermission("media"), ah(media.get));
r.patch("/media/:id", requirePermission("media"), ah(media.update));
r.get("/media/:id/usage", requirePermission("media"), ah(media.usage));
r.post("/media/:id/replace", requirePermission("media"), uploadLimiter, upload.array("files", 1), ah(media.replace));
r.delete("/media/:id", requirePermission("media"), ah(media.remove));

// ── Leads (CRM) ───────────────────────────────────────────────────────────────
r.get("/leads/statuses", requirePermission("leads"), ah(leads.statuses));
r.put("/leads/statuses", requirePermission("settings"), ah(leads.saveStatuses));
r.get("/leads/export", requirePermission("leads"), ah(leads.exportCsv));
r.get("/leads/assignable", requirePermission("leads"), ah(users.assignable));
r.get("/leads", requirePermission("leads"), ah(leads.list));
r.post("/leads", requirePermission("leads"), ah(leads.create));
r.get("/leads/:id", requirePermission("leads"), ah(leads.get));
r.patch("/leads/:id", requirePermission("leads"), ah(leads.update));
r.delete("/leads/:id", requirePermission("users"), ah(leads.remove));
r.post("/leads/:id/notes", requirePermission("leads"), ah(leads.addNote));
r.delete("/leads/:id/notes/:noteId", requirePermission("leads"), ah(leads.deleteNote));
r.post("/leads/:id/activities", requirePermission("leads"), ah(leads.logContact));

// ── Users (Super Admin) ───────────────────────────────────────────────────────
r.get("/users/roles", requirePermission("users"), ah(users.roles));
r.get("/users", requirePermission("users"), ah(users.list));
r.post("/users", requirePermission("users"), ah(users.create));
r.patch("/users/:id", requirePermission("users"), ah(users.update));
r.post("/users/:id/reset-password", requirePermission("users"), ah(users.resetPassword));
r.post("/users/:id/sign-out", requirePermission("users"), ah(users.signOutEverywhere));

export default r;
