/**
 * Reports which settings are configured (never their values) and tests the
 * database and Cloudinary connections.   npm run check -w backend
 */
import { v2 as cloudinary } from "cloudinary";
import { assertProductionConfig, cloudinaryConfigured, env, mediaDriver, smtpConfigured } from "../config/env.js";
import { connectDb, disconnectDb } from "../config/db.js";

const mark = (b) => (b ? "✓" : "✗");
const rows = [
  ["MONGODB_URI", Boolean(env.MONGODB_URI), "required"],
  ["JWT_ACCESS_SECRET (≥32 chars)", env.JWT_ACCESS_SECRET.length >= 32, "required"],
  ["JWT_REFRESH_SECRET (≥32 chars)", env.JWT_REFRESH_SECRET.length >= 32, "required"],
  ["COOKIE_SECRET (≥32 chars)", env.COOKIE_SECRET.length >= 32, "required"],
  ["CLIENT_URL", Boolean(process.env.CLIENT_URL), "required in production"],
  ["ADMIN_URL", Boolean(process.env.ADMIN_URL), "required in production"],
  ["API_BASE_URL", Boolean(process.env.API_BASE_URL), "required in production"],
  ["Cloudinary (CLOUD_NAME / API_KEY / API_SECRET)", cloudinaryConfigured, "required in production"],
  ["SMTP (SMTP_HOST / SMTP_FROM)", smtpConfigured, "optional — email notifications"],
  ["LEAD_NOTIFY_EMAILS", env.LEAD_NOTIFY_EMAILS.length > 0, "optional"],
  ["DEPLOY_HOOK_URL", Boolean(env.DEPLOY_HOOK_URL), "optional — rebuild static pages after publishing"],
  ["LEGACY_SHEET_URL", Boolean(env.LEGACY_SHEET_URL), "optional — copy leads to the Google Sheet"],
];
console.log(`Environment: ${env.NODE_ENV}   Media storage: ${mediaDriver()}\n`);
for (const [k, ok, note] of rows) console.log(`  ${mark(ok)} ${k.padEnd(48)} ${note}`);

const problems = assertProductionConfig();
if (problems.length) console.log(`\nProduction blockers:\n  - ${problems.join("\n  - ")}`);

if (env.MONGODB_URI) {
  try {
    await connectDb();
    console.log("\n✓ Database connection works.");
  } catch (err) {
    console.log(`\n✗ Database connection failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await disconnectDb().catch(() => {});
  }
}
if (cloudinaryConfigured) {
  try {
    cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET, secure: true });
    await cloudinary.api.ping();
    console.log("✓ Cloudinary credentials work.");
  } catch (err) {
    console.log(`✗ Cloudinary check failed: ${err.message || err.error?.message}`);
    process.exitCode = 1;
  }
}
