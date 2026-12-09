import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { auth, login, makeUser, setup, teardown } from "./helpers.js";

let request;
let token;
const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");

before(async () => {
  ({ request } = await setup());
  const u = await makeUser("superadmin");
  ({ token } = await login(request, u.email));
});
after(teardown);

describe("media library", () => {
  let assetId;
  test("uploads are checked by content, not by file name", async () => {
    const bad = await request.post("/api/v1/admin/media").set(auth(token)).attach("files", Buffer.from("<?php echo 1; ?>"), "photo.jpg");
    assert.equal(bad.status, 400);
    const ok = await request.post("/api/v1/admin/media").set(auth(token)).field("folder", "projects").attach("files", PNG, "kitchen.png");
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.uploaded[0].width, 1);
    assetId = ok.body.data.uploaded[0].id;
  });

  test("a file in use can't be deleted; usage is reported", async () => {
    const res = await request.post("/api/v1/admin/content/testimonials").set(auth(token)).send({ data: { name: "Real Customer", text: "Great work.", photo: { assetId } } });
    assert.equal(res.status, 201);
    const usage = await request.get(`/api/v1/admin/media/${assetId}/usage`).set(auth(token));
    assert.equal(usage.body.data.length, 1);
    assert.equal((await request.delete(`/api/v1/admin/media/${assetId}`).set(auth(token))).status, 409);
    const view = await request.get(`/api/v1/admin/content/testimonials/${res.body.data.id}`).set(auth(token));
    assert.match(view.body.data.draft.photo.url, /\/uploads\/projects\//, "references are hydrated with the file URL");
  });
});

describe("health and failure handling", () => {
  test("health reports the database state", async () => {
    const res = await request.get("/api/v1/health");
    assert.equal(res.status, 200);
    assert.equal(res.body.data.database, "connected");
  });

  test("dashboard returns real counts", async () => {
    const res = await request.get("/api/v1/admin/dashboard").set(auth(token));
    assert.equal(res.status, 200);
    assert.equal(typeof res.body.data.leads.total, "number");
  });

  test("security headers are set", async () => {
    const res = await request.get("/api/v1/health");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["x-powered-by"], undefined);
  });

  test("when the database is down the API answers 503 quickly (website uses its fallback)", async () => {
    await mongoose.disconnect();
    const t0 = Date.now();
    const res = await request.get("/api/v1/public/bundle");
    assert.equal(res.status, 503);
    assert.equal(res.body.success, false);
    assert.ok(Date.now() - t0 < 2000);
    const h = await request.get("/api/v1/health");
    assert.equal(h.status, 503);
  });
});
