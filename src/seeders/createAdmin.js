/**
 * Creates the first Super Admin (there is no public sign-up).
 *
 *   INITIAL_ADMIN_EMAIL=you@company.com INITIAL_ADMIN_PASSWORD='…' npm run create-admin -w backend
 *
 * Refuses to run when a Super Admin already exists (use Users in Swastam
 * Studio to add more people). The password is never printed; the person must
 * choose a new one at first sign-in.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "../config/env.js";
import { connectDb, disconnectDb } from "../config/db.js";
import { AdminUser } from "../models/index.js";
import { hashPassword, passwordProblem } from "../services/auth.js";

export async function createAdmin({ email = env.INITIAL_ADMIN_EMAIL, password = env.INITIAL_ADMIN_PASSWORD, name = env.INITIAL_ADMIN_NAME, log = console.log } = {}) {
  const e = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return { ok: false, message: "Set INITIAL_ADMIN_EMAIL to a valid email address." };
  const p = passwordProblem(password);
  if (p) return { ok: false, message: `INITIAL_ADMIN_PASSWORD: ${p}` };
  if (await AdminUser.exists({ role: "superadmin" })) return { ok: false, message: "A Super Admin already exists. Add more people from Users in Swastam Studio." };
  if (await AdminUser.exists({ email: e })) return { ok: false, message: "An account with this email already exists." };
  const user = await AdminUser.create({ name: name || "Swastam Admin", email: e, role: "superadmin", passwordHash: await hashPassword(password), mustChangePassword: true, active: true });
  log(`✓ Super Admin created for ${user.email}. Sign in to Swastam Studio; you'll be asked to choose a new password.`);
  return { ok: true, id: String(user._id) };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    await connectDb();
    const r = await createAdmin();
    if (!r.ok) console.error(`✗ ${r.message}`);
    process.exitCode = r.ok ? 0 : 1;
  } catch (err) {
    console.error("Could not create the admin:", err.message);
    process.exitCode = 1;
  } finally {
    await disconnectDb().catch(() => {});
  }
}
