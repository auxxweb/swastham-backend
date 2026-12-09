/** Starts the API: validates configuration, connects to MongoDB (with retry) and listens. */
import { assertProductionConfig, devSecretsIfMissing, env } from "./config/env.js";
import { connectDb, disconnectDb } from "./config/db.js";
import { createApp } from "./app.js";
import { startJobs, stopJobs } from "./jobs/index.js";
import { logger } from "./utils/logger.js";

devSecretsIfMissing();
const problems = assertProductionConfig();
if (problems.length) {
  if (env.isProd) {
    logger.error("Configuration incomplete — refusing to start", { problems });
    process.exit(1);
  }
  logger.warn("Configuration incomplete (development)", { problems });
}

const app = createApp();
const server = app.listen(env.PORT, () => logger.info(`Swastam API listening on port ${env.PORT}`));

let retry = null;
async function connectWithRetry(attempt = 1) {
  try {
    await connectDb();
    startJobs();
  } catch (err) {
    const wait = Math.min(60, 5 * attempt);
    logger.error(`MongoDB connection failed; retrying in ${wait}s`, { message: err.message });
    retry = setTimeout(() => connectWithRetry(attempt + 1), wait * 1000);
  }
}
if (env.MONGODB_URI) connectWithRetry();
else logger.error("MONGODB_URI is not set. The API will answer 503 until it is configured (see backend/.env.example).");

async function shutdown(signal) {
  logger.info(`${signal} received, shutting down`);
  clearTimeout(retry);
  stopJobs();
  server.close(async () => {
    await disconnectDb().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (err) => logger.error("Unhandled rejection", { message: err?.message }));
