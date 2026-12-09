/** Generic CMS endpoints: /admin/content/:resource[/:id][/action] */
import { can } from "../constants/roles.js";
import { describeBlocks, describeFields } from "../content/fields.js";
import { getResource, HOMEPAGE_SECTIONS, PROJECT_CATEGORIES, resources } from "../content/resources.js";
import * as content from "../services/content.js";
import { signPreviewToken } from "../services/auth.js";
import { env } from "../config/env.js";
import { forbidden, notFound, ok, pageMeta, pageParams } from "../utils/http.js";

/** Checks the resource exists and the user may edit it (content or settings permission). */
export function resourceGuard(req, _res, next) {
  const def = getResource(req.params.resource);
  if (!def) return next(notFound("That section doesn't exist."));
  if (!can(req.user, def.permission || "content")) return next(forbidden());
  req.resourceDef = def;
  next();
}

const idOf = (req) => (req.resourceDef.kind === "singleton" ? "main" : req.params.id);

export const schemas = async (req, res) => {
  const out = {};
  for (const [key, def] of Object.entries(resources)) {
    if (!can(req.user, def.permission || "content")) continue;
    out[key] = {
      key,
      kind: def.kind,
      label: def.label,
      singular: def.singular,
      description: def.description,
      permission: def.permission,
      titleField: def.titleField,
      slugField: def.slugField,
      imageField: def.imageField,
      filters: def.filters || [],
      fields: describeFields(def.fields),
    };
  }
  ok(res, { resources: out, blocks: describeBlocks(), homepageSections: HOMEPAGE_SECTIONS, projectCategories: PROJECT_CATEGORIES, siteUrl: env.SITE_URL });
};

export const list = async (req, res) => {
  if (req.resourceDef.kind === "singleton") return ok(res, await content.get(req.params.resource));
  const p = pageParams(req.query, { defLimit: 50, maxLimit: 200 });
  const { q, status, ...filter } = req.query;
  delete filter.page;
  delete filter.limit;
  const { items, total } = await content.list(req.params.resource, { q, status, filter, page: p.page, limit: p.limit });
  ok(res, items, { meta: pageMeta(total, p) });
};

export const get = async (req, res) => ok(res, await content.get(req.params.resource, idOf(req)));
export const create = async (req, res) => ok(res, await content.create(req.params.resource, req.body?.data ?? {}, req), { status: 201, message: "Saved as a draft." });
export const save = async (req, res) =>
  ok(res, await content.saveDraft(req.params.resource, idOf(req), req.body?.data ?? {}, req.body?.baseRevision, req), { message: "Draft saved. The website hasn't changed yet." });
export const publish = async (req, res) => {
  // "Save & publish" in one step: save the sent data first (if any), then publish.
  let base = req.body?.baseRevision;
  if (req.body?.data) {
    const saved = await content.saveDraft(req.params.resource, idOf(req), req.body.data, base, req);
    base = saved.draftRevision;
  }
  ok(res, await content.publish(req.params.resource, idOf(req), req, { baseRevision: base }), { message: "Published. The website now shows these changes." });
};
export const unpublish = async (req, res) => ok(res, await content.unpublish(req.params.resource, req.params.id, req), { message: "Removed from the website. It's kept here as a draft." });
export const discard = async (req, res) => ok(res, await content.discardDraft(req.params.resource, idOf(req), req), { message: "Unpublished changes discarded." });
export const duplicate = async (req, res) => ok(res, await content.duplicate(req.params.resource, req.params.id, req), { status: 201, message: "Copy created as a draft." });
export const remove = async (req, res) => ok(res, await content.remove(req.params.resource, req.params.id, req), { message: "Deleted." });
export const reorder = async (req, res) => ok(res, await content.reorder(req.params.resource, req.body?.ids, req), { message: "Order saved." });
export const versions = async (req, res) => ok(res, await content.versions(req.params.resource, idOf(req)));
export const restore = async (req, res) =>
  ok(res, await content.restoreVersion(req.params.resource, idOf(req), req.params.versionId, req), { message: "That version is now your draft. Publish it to put it back on the website." });

/** Signed, short-lived link for previewing a draft on the real website. */
export const previewToken = async (req, res) => {
  const id = idOf(req);
  await content.get(req.params.resource, id); // 404s if missing
  const token = signPreviewToken({ resource: req.params.resource, id: String(id) });
  ok(res, { token, expiresIn: 1800 });
};
