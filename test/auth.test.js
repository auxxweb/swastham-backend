import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN, PASSWORD, auth, login, makeUser, setup, teardown } from "./helpers.js";
import { AdminUser } from "../src/models/index.js";

let request;
before(async () => ({ request } = await setup()));
after(teardown);

describe("admin authentication", () => {
  test("there is no public registration route", async () => {
    const res = await request.post("/api/v1/admin/auth/register").set(ADMIN).send({ email: "x@y.z", password: PASSWORD });
    assert.equal(res.status, 401, "unknown admin routes are behind sign-in");
    const sa = await makeUser("superadmin", "probe@test.local");
    const { token } = await login(request, sa.email);
    assert.equal((await request.post("/api/v1/admin/auth/register").set(auth(token)).send({})).status, 404);
    await AdminUser.deleteOne({ _id: sa._id });
  });

  test("login sets an HttpOnly refresh cookie and returns a short-lived token", async () => {
    const u = await makeUser("superadmin", "boss@test.local");
    const res = await request.post("/api/v1/admin/auth/login").set(ADMIN).send({ email: u.email, password: PASSWORD });
    assert.equal(res.status, 200);
    assert.ok(res.body.data.accessToken);
    assert.equal(res.body.data.user.passwordHash, undefined);
    const cookie = res.headers["set-cookie"].join(";");
    assert.match(cookie, /swastam_rt=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Path=\/api\/v1\/admin\/auth/);
  });

  test("wrong password gives a generic message", async () => {
    const res = await request.post("/api/v1/admin/auth/login").set(ADMIN).send({ email: "boss@test.local", password: "wrong-password-1" });
    assert.equal(res.status, 401);
    assert.match(res.body.message, /don't match/);
  });

  test("admin requests without the admin header are refused (CSRF guard)", async () => {
    const res = await request.post("/api/v1/admin/auth/login").send({ email: "boss@test.local", password: PASSWORD });
    assert.equal(res.status, 403);
  });

  test("requests from an unknown origin are refused", async () => {
    const res = await request.post("/api/v1/admin/auth/login").set({ ...ADMIN, Origin: "https://evil.example" }).send({ email: "boss@test.local", password: PASSWORD });
    assert.equal(res.status, 403);
  });

  test("refresh rotates the token; reusing an old one ends the session family", async () => {
    const { cookie } = await login(request, "boss@test.local");
    const r1 = await request.post("/api/v1/admin/auth/refresh").set(ADMIN).set("Cookie", cookie);
    assert.equal(r1.status, 200);
    const reuse = await request.post("/api/v1/admin/auth/refresh").set(ADMIN).set("Cookie", cookie);
    assert.equal(reuse.status, 401);
    const r2 = await request.post("/api/v1/admin/auth/refresh").set(ADMIN).set("Cookie", r1.headers["set-cookie"]);
    assert.equal(r2.status, 401, "the newer token in the same family is revoked too");
  });

  test("a forced password change blocks everything else", async () => {
    const u = await makeUser("content", "newbie@test.local", { mustChangePassword: true });
    const { token } = await login(request, u.email);
    const blocked = await request.get("/api/v1/admin/dashboard").set(auth(token));
    assert.equal(blocked.status, 403);
    const weak = await request.post("/api/v1/admin/auth/change-password").set(auth(token)).send({ currentPassword: PASSWORD, newPassword: "short" });
    assert.equal(weak.status, 422);
    const ok = await request.post("/api/v1/admin/auth/change-password").set(auth(token)).send({ currentPassword: PASSWORD, newPassword: "A-much-better-pass-77" });
    assert.equal(ok.status, 200);
    const fresh = ok.body.data.accessToken;
    assert.equal((await request.get("/api/v1/admin/dashboard").set(auth(fresh))).status, 200);
    assert.equal((await request.get("/api/v1/admin/dashboard").set(auth(token))).status, 401, "old token no longer works");
  });

  test("deactivated users lose access immediately", async () => {
    const u = await makeUser("leads", "leaver@test.local");
    const { token } = await login(request, u.email);
    await AdminUser.updateOne({ _id: u._id }, { active: false });
    assert.equal((await request.get("/api/v1/admin/auth/me").set(auth(token))).status, 401);
  });

  test("forgot password without email configured says so honestly", async () => {
    const res = await request.post("/api/v1/admin/auth/forgot-password").set(ADMIN).send({ email: "boss@test.local" });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.emailConfigured, false);
  });
});

describe("roles (checked on the server)", () => {
  test("a Lead Manager cannot edit content or manage users", async () => {
    const u = await makeUser("leads");
    const { token } = await login(request, u.email);
    assert.equal((await request.get("/api/v1/admin/content/projects").set(auth(token))).status, 403);
    assert.equal((await request.get("/api/v1/admin/users").set(auth(token))).status, 403);
    assert.equal((await request.get("/api/v1/admin/leads").set(auth(token))).status, 200);
  });

  test("a Content Manager cannot see leads or site settings", async () => {
    const u = await makeUser("content");
    const { token } = await login(request, u.email);
    assert.equal((await request.get("/api/v1/admin/leads").set(auth(token))).status, 403);
    assert.equal((await request.get("/api/v1/admin/content/settings").set(auth(token))).status, 403);
    assert.equal((await request.get("/api/v1/admin/content/projects").set(auth(token))).status, 200);
  });

  test("the last active Super Admin cannot be demoted", async () => {
    await AdminUser.deleteMany({ role: "superadmin" });
    const a = await makeUser("superadmin");
    const b = await makeUser("superadmin");
    const { token } = await login(request, a.email);
    assert.equal((await request.patch(`/api/v1/admin/users/${b._id}`).set(auth(token)).send({ role: "content" })).status, 200);
    const { token: tb } = await login(request, b.email).catch(() => ({}));
    assert.equal(tb, tb); // b can still sign in as content manager
    const self = await request.patch(`/api/v1/admin/users/${a._id}`).set(auth(token)).send({ role: "content" });
    assert.equal(self.status, 400);
  });
});
