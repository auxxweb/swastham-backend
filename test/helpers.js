import "./_env.js";
import fs from "node:fs/promises";
import path from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import supertest from "supertest";
import { createApp } from "../src/app.js";
import { connectDb, disconnectDb } from "../src/config/db.js";
import { env } from "../src/config/env.js";
import { AdminUser } from "../src/models/index.js";
import { hashPassword } from "../src/services/auth.js";

let mongo;
export const ADMIN = { "X-Swastam-Admin": "1", Origin: "http://admin.test" };
export const PASSWORD = "Correct-horse-42";

export async function setup() {
  mongo = await MongoMemoryServer.create();
  await connectDb(mongo.getUri());
  const app = createApp();
  return { app, request: supertest(app) };
}

export async function teardown() {
  await disconnectDb();
  await mongo?.stop();
  await fs.rm(path.join(env.root, "uploads"), { recursive: true, force: true }).catch(() => {});
}

export async function resetDb() {
  for (const c of Object.values(mongoose.connection.collections)) await c.deleteMany({});
}

export async function makeUser(role = "superadmin", email = `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`, extra = {}) {
  return AdminUser.create({ name: `${role} user`, email, role, passwordHash: await hashPassword(PASSWORD), active: true, ...extra });
}

/** Signs in and returns { token, cookie, user }. */
export async function login(request, email, password = PASSWORD) {
  const res = await request.post("/api/v1/admin/auth/login").set(ADMIN).send({ email, password });
  if (res.status !== 200) throw new Error(`login failed ${res.status} ${res.body.message}`);
  return { token: res.body.data.accessToken, cookie: res.headers["set-cookie"], user: res.body.data.user };
}

export const auth = (token) => ({ ...ADMIN, Authorization: `Bearer ${token}` });
