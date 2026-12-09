import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { auth, login, makeUser, setup, teardown } from "./helpers.js";

let request;
let token;
before(async () => {
  ({ request } = await setup());
  const u = await makeUser("superadmin");
  ({ token } = await login(request, u.email));
});
after(teardown);

const api = (method, url) => request[method](`/api/v1/admin${url}`).set(auth(token));

describe("draft / publish workflow", () => {
  let collectionId;
  let projectId;
  let rev;

  test("an empty database reports resources as unmanaged (website keeps its built-in content)", async () => {
    const res = await request.get("/api/v1/public/projects");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, []);
    assert.equal(res.body.meta.managed, false);
  });

  test("schemas describe every editable resource", async () => {
    const res = await api("get", "/schemas");
    assert.equal(res.status, 200);
    assert.ok(res.body.data.resources.projects.fields.title);
    assert.ok(res.body.data.blocks.paragraph);
  });

  test("saving a draft does not change the website", async () => {
    const c = await api("post", "/content/project-collections").send({ data: { title: "Kitchens", slug: "kitchens", cover: { local: "project-09" } } });
    assert.equal(c.status, 201);
    collectionId = c.body.data.id;
    const p = await api("post", "/content/projects").send({ data: { title: "Test Kitchen", slug: "test-kitchen", collection: collectionId, category: "Modular Kitchen", cover: { local: "project-10" } } });
    assert.equal(p.status, 201);
    projectId = p.body.data.id;
    rev = p.body.data.draftRevision;
    const pub = await request.get("/api/v1/public/projects");
    assert.equal(pub.body.data.length, 0, "drafts are never public");
    assert.equal(pub.body.meta.managed, false, "a first draft never empties the website section (built-in content stays)");
  });

  test("publishing requires referenced items to be published first", async () => {
    const res = await api("post", `/content/projects/${projectId}/publish`).send({ baseRevision: rev });
    assert.equal(res.status, 422);
    assert.match(JSON.stringify(res.body.details), /isn't published yet/);
  });

  test("publish makes it live, with a version snapshot", async () => {
    assert.equal((await api("post", `/content/project-collections/${collectionId}/publish`).send({})).status, 200);
    const res = await api("post", `/content/projects/${projectId}/publish`).send({ baseRevision: rev });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, "published");
    const pub = await request.get("/api/v1/public/projects/kitchens/test-kitchen");
    assert.equal(pub.status, 200);
    assert.equal(pub.body.data.title, "Test Kitchen");
    assert.equal(pub.body.data.collectionSlug, "kitchens");
    const v = await api("get", `/content/projects/${projectId}/versions`);
    assert.equal(v.body.data.length, 1);
  });

  test("a stale save is rejected instead of overwriting someone else's work", async () => {
    const cur = await api("get", `/content/projects/${projectId}`);
    const base = cur.body.data.draftRevision;
    const a = await api("put", `/content/projects/${projectId}`).send({ data: { ...cur.body.data.draft, title: "Edit A" }, baseRevision: base });
    assert.equal(a.status, 200);
    const b = await api("put", `/content/projects/${projectId}`).send({ data: { ...cur.body.data.draft, title: "Edit B" }, baseRevision: base });
    assert.equal(b.status, 409);
    const live = await request.get("/api/v1/public/projects/kitchens/test-kitchen");
    assert.equal(live.body.data.title, "Test Kitchen", "unpublished edits stay off the website");
  });

  test("validation explains problems in plain language", async () => {
    const res = await api("post", "/content/projects").send({ data: { title: "Bad", slug: "Not A Slug!" } });
    assert.equal(res.status, 422);
    assert.match(res.body.details.errors[0].message, /lowercase letters/);
  });

  test("duplicate web addresses are refused", async () => {
    const res = await api("post", "/content/projects").send({ data: { title: "Copy", slug: "test-kitchen" } });
    assert.equal(res.status, 422);
    assert.match(JSON.stringify(res.body.details), /already used/);
  });

  test("rich text is sanitised (scripts and event handlers removed)", async () => {
    const res = await api("post", "/content/pages").send({
      data: { title: "Story", slug: "our-story", blocks: [{ type: "paragraph", html: '<p onclick="x()">Hi<script>alert(1)</script><a href="javascript:alert(1)">x</a></p>' }] },
    });
    assert.equal(res.status, 201);
    const html = res.body.data.draft.blocks[0].html;
    assert.doesNotMatch(html, /script|onclick|javascript:/i);
  });

  test("custom pages can't take a built-in address", async () => {
    const res = await api("post", "/content/pages").send({ data: { title: "Contact 2", slug: "contact" } });
    assert.equal(res.status, 422);
  });

  test("categories in use can't be deleted", async () => {
    const res = await api("delete", `/content/project-collections/${collectionId}`);
    assert.equal(res.status, 409);
  });

  test("unpublish removes it from the website but keeps it", async () => {
    assert.equal((await api("post", `/content/projects/${projectId}/unpublish`).send({})).status, 200);
    assert.equal((await request.get("/api/v1/public/projects/kitchens/test-kitchen")).status, 404);
    assert.equal((await api("get", `/content/projects/${projectId}`)).status, 200);
  });

  test("preview tokens show drafts; without a valid token nothing is shown", async () => {
    const t = await api("post", `/content/projects/${projectId}/preview-token`).send({});
    assert.equal(t.status, 200);
    const ok = await request.get(`/api/v1/public/preview?token=${t.body.data.token}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.data.title, "Edit A");
    assert.equal((await request.get("/api/v1/public/preview?token=forged")).status, 401);
  });

  test("operator injection in query strings is neutralised", async () => {
    const res = await request.get("/api/v1/public/projects?collection[$ne]=x");
    assert.equal(res.status, 200);
  });
});
