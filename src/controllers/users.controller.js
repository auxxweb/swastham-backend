/** Team members (Super Admin only). Accounts are created here — there is no public sign-up. */
import mongoose from "mongoose";
import { ROLE_KEYS, ROLES } from "../constants/roles.js";
import { AdminUser } from "../models/index.js";
import { logActivity } from "../services/activity.js";
import { hashPassword, passwordProblem, revokeAllSessions } from "../services/auth.js";
import { plain } from "../content/fields.js";
import { badRequest, conflict, notFound, ok, validationError } from "../utils/http.js";
import { userView } from "./auth.controller.js";

export const roles = async (_req, res) => ok(res, Object.entries(ROLES).map(([key, r]) => ({ key, label: r.label, description: r.description, permissions: r.permissions })));

export const list = async (_req, res) => {
  const users = await AdminUser.find().sort({ createdAt: 1 }).lean();
  ok(res, users.map(userView));
};

/** Light list for "assign to" pickers (anyone with lead access can see names). */
export const assignable = async (_req, res) => {
  const users = await AdminUser.find({ active: true, role: { $in: ["superadmin", "leads"] } }).select("name role").sort({ name: 1 }).lean();
  ok(res, users.map((u) => ({ id: String(u._id), name: u.name, role: u.role })));
};

function cleanUser(b, { partial } = {}) {
  const errors = [];
  const out = {};
  if (!partial || b.name !== undefined) {
    out.name = plain(b.name).slice(0, 80);
    if (out.name.length < 2) errors.push({ path: "name", message: "Please enter a name." });
  }
  if (!partial || b.email !== undefined) {
    out.email = String(b.email || "").trim().toLowerCase().slice(0, 160);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(out.email)) errors.push({ path: "email", message: "Please enter a valid email address." });
  }
  if (!partial || b.role !== undefined) {
    out.role = b.role;
    if (!ROLE_KEYS.includes(out.role)) errors.push({ path: "role", message: "Please choose a role." });
  }
  if (b.active !== undefined) out.active = Boolean(b.active);
  return { out, errors };
}

async function guardLastSuperadmin(user, next) {
  const demoted = next.role !== undefined && next.role !== "superadmin";
  const losing = user.role === "superadmin" && user.active && (demoted || next.active === false);
  if (!losing) return;
  const others = await AdminUser.countDocuments({ _id: { $ne: user._id }, role: "superadmin", active: true });
  if (!others) throw badRequest("There must always be at least one active Super Admin.");
}

export const create = async (req, res) => {
  const { out, errors } = cleanUser(req.body || {});
  const p = passwordProblem(req.body?.password);
  if (p) errors.push({ path: "password", message: p });
  if (errors.length) throw validationError(errors);
  if (await AdminUser.exists({ email: out.email })) throw conflict("A team member with this email already exists.");
  const user = await AdminUser.create({ ...out, active: out.active ?? true, passwordHash: await hashPassword(req.body.password), mustChangePassword: true, createdBy: req.user._id });
  await logActivity(req, "created user", { resource: "users", resourceId: user._id, summary: `Added ${user.name} as ${ROLES[user.role].label}` });
  ok(res, userView(user), { status: 201, message: `${user.name} can now sign in. They'll be asked to choose a new password.` });
};

async function findUser(id) {
  if (!mongoose.isValidObjectId(id)) throw notFound();
  const u = await AdminUser.findById(id);
  if (!u) throw notFound("This team member no longer exists.");
  return u;
}

export const update = async (req, res) => {
  const user = await findUser(req.params.id);
  const { out, errors } = cleanUser(req.body || {}, { partial: true });
  if (errors.length) throw validationError(errors);
  if (String(user._id) === String(req.user._id) && (out.active === false || (out.role && out.role !== user.role))) {
    throw badRequest("You can't change your own role or switch off your own account. Ask another Super Admin.");
  }
  await guardLastSuperadmin(user, out);
  if (out.email && out.email !== user.email && (await AdminUser.exists({ email: out.email }))) throw conflict("A team member with this email already exists.");
  const endSessions = (out.active === false && user.active) || (out.role && out.role !== user.role);
  Object.assign(user, out);
  await user.save();
  if (endSessions) await revokeAllSessions(user._id);
  await logActivity(req, "updated user", { resource: "users", resourceId: user._id, summary: `Updated ${user.name}` });
  ok(res, userView(await AdminUser.findById(user._id)), { message: "Saved." });
};

/** Sets a temporary password; the person must change it at next sign-in. */
export const resetPassword = async (req, res) => {
  const user = await findUser(req.params.id);
  const p = passwordProblem(req.body?.password);
  if (p) throw validationError([{ path: "password", message: p }]);
  user.passwordHash = await hashPassword(req.body.password);
  user.mustChangePassword = true;
  user.failedLogins = 0;
  user.lockUntil = undefined;
  await user.save();
  await revokeAllSessions(user._id);
  await logActivity(req, "reset user password", { resource: "users", resourceId: user._id, summary: `Set a temporary password for ${user.name}` });
  ok(res, null, { message: `Temporary password set. Share it with ${user.name} privately.` });
};

export const signOutEverywhere = async (req, res) => {
  const user = await findUser(req.params.id);
  await revokeAllSessions(user._id);
  await logActivity(req, "signed out user", { resource: "users", resourceId: user._id, summary: `Signed ${user.name} out of all devices` });
  ok(res, null, { message: `${user.name} has been signed out everywhere.` });
};
