/**
 * Development without MongoDB Atlas: starts a throwaway in-memory MongoDB,
 * seeds the website content, creates a local Super Admin and runs the API.
 * Data disappears when you stop it. Never used in production.
 *
 *   npm run dev:memory -w backend
 */
import crypto from "node:crypto";
import { MongoMemoryServer } from "mongodb-memory-server";

if (process.env.NODE_ENV === "production") {
  console.error("dev:memory is for development only.");
  process.exit(1);
}
const mongo = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongo.getUri();
process.env.MEDIA_DRIVER ||= "local";

const email = process.env.DEV_ADMIN_EMAIL || "admin@swastam.local";
const password = process.env.DEV_ADMIN_PASSWORD || `Dev-${crypto.randomBytes(6).toString("hex")}1`;

const { connectDb } = await import("../src/config/db.js");
await connectDb();
const { seed } = await import("../src/seeders/seed.js");
await seed({ dryRun: false });
const { AdminUser } = await import("../src/models/index.js");
const { hashPassword } = await import("../src/services/auth.js");
await AdminUser.create({ name: "Local Admin", email, role: "superadmin", passwordHash: await hashPassword(password), active: true });
console.log(`\n  In-memory database ready (development only).\n  Swastam Studio sign-in: ${email} / ${password}\n`);

await import("../src/server.js");
const stop = async () => {
  await mongo.stop().catch(() => {});
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
