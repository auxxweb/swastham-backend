import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { auth, login, makeUser, setup, teardown } from "./helpers.js";
import { Lead, Notification } from "../src/models/index.js";

let request;
let token;
before(async () => {
  ({ request } = await setup());
  const u = await makeUser("leads");
  ({ token } = await login(request, u.email));
});
after(teardown);

const lead = (o = {}) => ({ name: "Asha Varghese", phoneNumber: "+91 98765 43210", email: "asha@example.com", projectType: "Modular Kitchen", location: "Kakkanad", message: "Need a kitchen", ...o });

describe("public enquiries", () => {
  test("creates a lead and returns only a reference number", async () => {
    const res = await request.post("/api/v1/public/leads").send(lead({ submissionId: "sub_abcdef123456" }));
    assert.equal(res.status, 201);
    assert.match(res.body.data.reference, /^SW-\d{5}$/);
    assert.deepEqual(Object.keys(res.body.data).sort(), ["duplicate", "reference"]);
    assert.equal(await Notification.countDocuments({ type: "lead" }), 1);
  });

  test("a retried submission does not create a duplicate lead or notification", async () => {
    const res = await request.post("/api/v1/public/leads").send(lead({ submissionId: "sub_abcdef123456" }));
    assert.equal(res.status, 200);
    assert.equal(res.body.data.duplicate, true);
    assert.equal(await Lead.countDocuments(), 1);
    assert.equal(await Notification.countDocuments({ type: "lead" }), 1);
  });

  test("invalid details are rejected with field messages", async () => {
    const res = await request.post("/api/v1/public/contact").send({ name: "A", phoneNumber: "12" });
    assert.equal(res.status, 422);
    const paths = res.body.details.errors.map((e) => e.path);
    assert.ok(paths.includes("name") && paths.includes("phoneNumber"));
  });

  test("HTML in submissions is stored as plain text", async () => {
    await request.post("/api/v1/public/inquiries").send(lead({ name: "<b>Ravi</b><script>x</script>", phoneNumber: "9876501234" }));
    const l = await Lead.findOne({ phone: "9876501234" }).lean();
    assert.equal(l.name, "Ravi");
  });

  test("honeypot submissions are silently ignored", async () => {
    const before = await Lead.countDocuments();
    const res = await request.post("/api/v1/public/leads").send(lead({ website: "http://spam" }));
    assert.equal(res.status, 201);
    assert.equal(await Lead.countDocuments(), before);
  });

  test("leads are never exposed by public endpoints", async () => {
    for (const url of ["/api/v1/public/leads", "/api/v1/public/bundle", "/api/v1/public/site"]) {
      const res = await request.get(url);
      assert.doesNotMatch(JSON.stringify(res.body), /asha@example\.com|98765 43210/);
    }
    assert.equal((await request.get("/api/v1/admin/leads")).status, 403, "admin endpoints need the admin header");
  });
});

describe("lead CRM", () => {
  let id;
  test("lists, filters and searches leads", async () => {
    const res = await request.get("/api/v1/admin/leads?q=Asha%20Varghese").set(auth(token));
    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 1);
    id = res.body.data[0].id;
    assert.equal(res.body.meta.total, 1);
  });

  test("status changes, notes and contact logs build a timeline", async () => {
    assert.equal((await request.patch(`/api/v1/admin/leads/${id}`).set(auth(token)).send({ status: "site_visit", followUpAt: "2030-01-05T10:00:00Z" })).status, 200);
    assert.equal((await request.post(`/api/v1/admin/leads/${id}/notes`).set(auth(token)).send({ text: "Prefers evenings" })).status, 201);
    const r = await request.post(`/api/v1/admin/leads/${id}/activities`).set(auth(token)).send({ type: "call", summary: "Discussed layout" });
    assert.equal(r.status, 201);
    const types = r.body.data.activities.map((a) => a.type);
    assert.ok(types.includes("status") && types.includes("followup") && types.includes("note") && types.includes("call") && types.includes("created"));
    assert.equal(r.body.data.notes[0].text, "Prefers evenings");
  });

  test("an unknown stage is refused", async () => {
    assert.equal((await request.patch(`/api/v1/admin/leads/${id}`).set(auth(token)).send({ status: "made_up" })).status, 400);
  });

  test("CSV export works and guards against spreadsheet formulas", async () => {
    await request.post("/api/v1/public/leads").send(lead({ name: "=HYPERLINK(1)", phoneNumber: "9876509999" }));
    const res = await request.get("/api/v1/admin/leads/export").set(auth(token));
    assert.equal(res.status, 200);
    assert.match(res.headers["content-type"], /text\/csv/);
    assert.match(res.text, /'=HYPERLINK/);
  });

  test("stages in use can't be removed from the pipeline", async () => {
    const sa = await makeUser("superadmin");
    const { token: t } = await login(request, sa.email);
    const statuses = (await request.get("/api/v1/admin/leads/statuses").set(auth(t))).body.data.statuses;
    const res = await request.put("/api/v1/admin/leads/statuses").set(auth(t)).send({ statuses: statuses.filter((s) => s.key !== "site_visit") });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /still in/);
  });
});
