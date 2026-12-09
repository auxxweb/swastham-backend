import mongoose from "mongoose";
import { env } from "./env.js";
import { logger } from "../utils/logger.js";

mongoose.set("strictQuery", true);
// NoSQL-injection guard: request bodies/queries are stripped of $-operators and
// dotted keys by middleware/security.js, and user values are cast to strings
// before they reach a filter.

let state = "disconnected";

export function dbState() {
  const map = { 0: "disconnected", 1: "connected", 2: "connecting", 3: "disconnecting" };
  return map[mongoose.connection.readyState] || "unknown";
}

export async function connectDb(uri = env.MONGODB_URI) {
  if (!uri) throw new Error("MONGODB_URI is not configured");
  mongoose.connection.on("connected", () => logger.info("MongoDB connected"));
  mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  mongoose.connection.on("error", (err) => logger.error("MongoDB error", { message: err.message }));
  await mongoose.connect(uri, {
    dbName: env.MONGODB_DB || undefined,
    maxPoolSize: 20,
    minPoolSize: 1,
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 45_000,
    autoIndex: true,
  });
  state = "connected";
  return mongoose.connection;
}

export async function disconnectDb() {
  await mongoose.disconnect();
  state = "disconnected";
}
