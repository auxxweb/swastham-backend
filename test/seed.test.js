import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { resetDb, setup, teardown } from "./helpers.js";
import { seed } from "../src/seeders/seed.js";
import { contentModels } from "../src/models/index.js";

let request;
before(async () => ({ request } = await setup()));
after(teardown);

describe("seeding", () => {
  test("dry run validates everything and writes nothing", async () => {
    await resetDb();
    const r = await seed({ dryRun: true, log: () => {} });
    assert.equal(r.ok, true, JSON.stringify(r.problems));
    assert.equal(await contentModels.projects.countDocuments(), 0);
    assert.equal(r.summary.projects, 13);
  });

  test("publishes the existing website content", async () => {
    const r = await seed({ dryRun: false, log: () => {} });
    assert.equal(r.ok, true);
    const res = await request.get("/api/v1/public/bundle");
    assert.equal(res.status, 200);
    const { data, meta } = res.body;
    assert.equal(meta.managed.projects, true);
    assert.equal(data.projects.length, 13);
    assert.equal(data.services.length, 10);
    assert.equal(data.blogs.length, 10);
    assert.equal(data.testimonials.length, 6);
    assert.equal(data.homepage.hero.heading, "Spaces That Feel Like Home.");
    assert.equal(data.settings.contact.email, "info@swastaminteriors.com");
    assert.ok(data.projects.every((p) => p.collectionSlug), "every project resolves its collection");
    assert.deepEqual(data.projects[0].cover, { local: data.projects[0].cover.local });
  });

  test("never overwrites or re-creates content an editor has changed", async () => {
    const one = await contentModels.projects.findOne({ seedKey: "project:kaloor-formal-dining" });
    await contentModels.projects.deleteOne({ _id: one._id });
    await contentModels.services.updateOne({ seedKey: "service:wardrobes" }, { $set: { "published.title": "Edited by editor" } });
    const r = await seed({ dryRun: false, log: () => {} });
    assert.equal(r.ok, true);
    assert.equal(await contentModels.projects.countDocuments(), 12, "deleted project stays deleted");
    const s = await contentModels.services.findOne({ seedKey: "service:wardrobes" }).lean();
    assert.equal(s.published.title, "Edited by editor");
  });
});
