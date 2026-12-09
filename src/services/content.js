/**
 * Draft / publish engine shared by every CMS resource.
 *
 *  • Saving only ever touches `draft` (the live website is unaffected).
 *  • Publishing validates the draft strictly, copies it to `published`,
 *    stores a version snapshot and bumps the site-wide content version.
 *  • Saves carry the revision they were based on; a stale revision is rejected
 *    with 409 so two editors can't silently overwrite each other.
 */
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { collectAssetIds, validate } from "../content/fields.js";
import { getResource, SYSTEM_PAGES } from "../content/resources.js";
import { contentModels, nextSequence, PageVersion } from "../models/index.js";
import { badRequest, conflict, forbidden, notFound, validationError } from "../utils/http.js";
import { logActivity } from "./activity.js";
import { triggerDeployHook } from "./deploy.js";
import { hydrateMedia } from "./media.js";
import { notify } from "./notify.js";

/** Slugs that can't be used for custom pages (they're real website sections). */
const RESERVED_PAGE_SLUGS = new Set([...SYSTEM_PAGES, "projects", "services", "blogs", "admin", "api", "uploads", "images", "assets", "brochures", "404", "sitemap", "robots", "villa", "p", "preview"]);

export function resolve(resourceKey) {
  const def = getResource(resourceKey);
  const Model = contentModels[resourceKey];
  if (!def || !Model) throw notFound("That section doesn't exist.");
  return { def, Model };
}

const plainDoc = (doc) => (doc?.toObject ? doc.toObject({ minimize: false }) : doc);

export function summarize(def, doc) {
  const d = doc.draft || {};
  const p = doc.published || {};
  const title = d[def.titleField] || p[def.titleField] || def.singular;
  return {
    id: String(doc._id),
    title: typeof title === "string" ? title : def.singular,
    slug: def.slugField ? d[def.slugField] || p[def.slugField] : undefined,
    image: def.imageField ? d[def.imageField] || p[def.imageField] : undefined,
    status: doc.status,
    hasUnpublishedChanges: doc.hasUnpublishedChanges,
    order: doc.order,
    system: Boolean(d.system),
    key: d.key,
    filters: Object.fromEntries((def.filters || []).map((k) => [k, d[k]])),
    publishedAt: doc.publishedAt,
    updatedAt: doc.updatedAt,
  };
}

export function adminView(def, doc) {
  const o = plainDoc(doc);
  return {
    id: String(o._id),
    resource: def.key,
    draft: o.draft || {},
    published: o.published,
    status: o.status,
    hasUnpublishedChanges: o.hasUnpublishedChanges,
    draftRevision: o.draftRevision,
    publishedVersion: o.publishedVersion,
    publishedAt: o.publishedAt,
    order: o.order,
    updatedAt: o.updatedAt,
    createdAt: o.createdAt,
  };
}

/** Preserves fields editors must not change (system page keys, fixed list items). */
function protectLocked(resourceKey, value, existing = {}) {
  if (resourceKey === "pages" && existing.system) {
    value.system = true;
    value.key = existing.key;
    value.slug = existing.slug;
  } else if (resourceKey === "pages") {
    value.system = false;
    delete value.key;
  }
  if (resourceKey === "forms" && value.inquiry) {
    const prev = existing.inquiry?.fields;
    if (Array.isArray(prev) && prev.length) {
      const byKey = new Map((value.inquiry.fields || []).map((x) => [x.key, x]));
      value.inquiry.fields = prev.map((x) => ({ ...x, ...(byKey.get(x.key) || {}), key: x.key, _key: x._key }));
    }
    for (const fld of value.inquiry.fields || []) {
      if (fld.key === "name" || fld.key === "phoneNumber") {
        fld.visible = true;
        fld.required = true;
      }
    }
  }
  return value;
}

async function checkSlug(resourceKey, def, Model, value, id) {
  if (!def.slugField) return [];
  const slug = value[def.slugField];
  if (!slug) return [];
  const errors = [];
  if (resourceKey === "pages" && !value.system && RESERVED_PAGE_SLUGS.has(slug)) {
    errors.push({ path: def.slugField, label: "Page address", message: `"${slug}" is already used by a built-in part of the website. Please choose another address.` });
  }
  const clash = await Model.findOne({
    _id: { $ne: id },
    $or: [{ [`draft.${def.slugField}`]: slug }, { [`published.${def.slugField}`]: slug }],
  }).lean();
  if (clash) {
    const t = clash.draft?.[def.titleField] || clash.published?.[def.titleField] || "another item";
    errors.push({ path: def.slugField, label: def.fields[def.slugField].label, message: `This web address is already used by "${t}". Please choose a different one.` });
  }
  return errors;
}

function mediaRefsOf(...vals) {
  const ids = new Set();
  for (const v of vals) if (v) collectAssetIds(v, ids);
  return [...ids].map((s) => new mongoose.Types.ObjectId(s));
}

const ctx = { siteUrl: env.SITE_URL };

// ── Queries ───────────────────────────────────────────────────────────────────
export async function getSingletonDoc(Model) {
  let doc = await Model.findOne({ singletonKey: "main" });
  if (!doc) doc = await Model.create({ singletonKey: "main", draft: {}, status: "draft", hasUnpublishedChanges: false });
  return doc;
}

export async function list(resourceKey, { q, status, filter = {}, page = 1, limit = 50 } = {}) {
  const { def, Model } = resolve(resourceKey);
  if (def.kind === "singleton") throw badRequest("This section has a single page; open it directly.");
  const query = {};
  if (status === "draft" || status === "published" || status === "unpublished") query.status = status;
  if (status === "changes") query.hasUnpublishedChanges = true;
  if (q) {
    const rx = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 80), "i");
    const or = [def.titleField, def.slugField].filter(Boolean).map((k) => ({ [`draft.${k}`]: rx }));
    if (or.length) query.$or = or;
  }
  for (const [k, v] of Object.entries(filter)) {
    if ((def.filters || []).includes(k) && v !== undefined && v !== "") query[`draft.${k}`] = v === "true" ? true : v === "false" ? false : String(v);
  }
  const total = await Model.countDocuments(query);
  const docs = await Model.find(query)
    .sort({ order: 1, createdAt: 1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .lean();
  const items = docs.map((d) => summarize({ ...def, key: resourceKey }, d));
  await hydrateMedia(items);
  return { items, total };
}

export async function get(resourceKey, id) {
  const { def, Model } = resolve(resourceKey);
  const doc = def.kind === "singleton" ? await getSingletonDoc(Model) : await findById(Model, id);
  const view = adminView({ ...def, key: resourceKey }, doc);
  await hydrateMedia(view.draft, view.published);
  return view;
}

async function findById(Model, id) {
  if (!mongoose.isValidObjectId(id)) throw notFound();
  const doc = await Model.findById(id);
  if (!doc) throw notFound("This item no longer exists. It may have been deleted.");
  return doc;
}

// ── Mutations ─────────────────────────────────────────────────────────────────
export async function create(resourceKey, data, req) {
  const { def, Model } = resolve(resourceKey);
  if (def.kind === "singleton") throw badRequest("This section already exists.");
  const { value, errors } = validate(def.fields, data, ctx);
  protectLocked(resourceKey, value, {});
  errors.push(...(await checkSlug(resourceKey, def, Model, value, null)));
  if (errors.length) throw validationError(errors);
  const last = await Model.findOne().sort({ order: -1 }).select("order").lean();
  const doc = await Model.create({
    draft: value,
    status: "draft",
    hasUnpublishedChanges: true,
    order: (last?.order ?? -1) + 1,
    lastEditedBy: req.user?._id,
    mediaRefs: mediaRefsOf(value),
  });
  await logActivity(req, "created", { resource: resourceKey, resourceId: doc._id, summary: `Created ${def.singular.toLowerCase()} "${value[def.titleField] || ""}"` });
  return get(resourceKey, doc._id);
}

export async function saveDraft(resourceKey, id, data, baseRevision, req) {
  const { def, Model } = resolve(resourceKey);
  const doc = def.kind === "singleton" ? await getSingletonDoc(Model) : await findById(Model, id);
  if (baseRevision != null && Number(baseRevision) !== doc.draftRevision) {
    throw conflict("Someone else saved changes to this while you were editing. Reload to see their version before saving again.", { currentRevision: doc.draftRevision });
  }
  const { value, errors } = validate(def.fields, data, ctx);
  protectLocked(resourceKey, value, doc.draft || {});
  errors.push(...(await checkSlug(resourceKey, def, Model, value, doc._id)));
  if (errors.length) throw validationError(errors);
  const updated = await Model.findOneAndUpdate(
    { _id: doc._id, draftRevision: doc.draftRevision },
    {
      $set: { draft: value, hasUnpublishedChanges: true, lastEditedBy: req.user?._id, mediaRefs: mediaRefsOf(value, doc.published) },
      $inc: { draftRevision: 1 },
    },
    { new: true }
  );
  if (!updated) throw conflict("Someone else saved changes to this at the same moment. Reload and try again.");
  await logActivity(req, "saved draft", { resource: resourceKey, resourceId: doc._id, summary: `Saved changes to ${labelOf(def, value)}` });
  return get(resourceKey, doc._id);
}

const labelOf = (def, value) => (def.kind === "singleton" ? def.singular : `${def.singular.toLowerCase()} "${value?.[def.titleField] || ""}"`);

export async function publish(resourceKey, id, req, { baseRevision } = {}) {
  const { def, Model } = resolve(resourceKey);
  const doc = def.kind === "singleton" ? await getSingletonDoc(Model) : await findById(Model, id);
  if (baseRevision != null && Number(baseRevision) !== doc.draftRevision) {
    throw conflict("This was changed by someone else since you opened it. Reload to review their changes before publishing.");
  }
  const { value, errors } = validate(def.fields, doc.draft || {}, { ...ctx, publish: true });
  protectLocked(resourceKey, value, doc.draft || {});
  errors.push(...(await checkSlug(resourceKey, def, Model, value, doc._id)));
  errors.push(...(await referenceProblems(resourceKey, value)));
  if (errors.length) throw validationError(errors, "Please complete the highlighted details before publishing.");

  const version = (doc.publishedVersion || 0) + 1;
  const now = new Date();
  const updated = await Model.findOneAndUpdate(
    { _id: doc._id, draftRevision: doc.draftRevision },
    {
      $set: {
        published: value,
        draft: value,
        status: "published",
        hasUnpublishedChanges: false,
        publishedAt: now,
        publishedBy: req.user?._id,
        publishedVersion: version,
        mediaRefs: mediaRefsOf(value),
      },
    },
    { new: true }
  );
  if (!updated) throw conflict("This changed while publishing. Please try again.");
  await PageVersion.create({
    resource: resourceKey,
    docId: doc._id,
    version,
    data: value,
    title: typeof value[def.titleField] === "string" ? value[def.titleField] : def.singular,
    publishedBy: req.user?._id,
    publishedByName: req.user?.name,
  });
  await bumpContentVersion();
  await logActivity(req, "published", { resource: resourceKey, resourceId: doc._id, summary: `Published ${labelOf(def, value)}`, meta: { version } });
  await notify({ type: "published", title: `${def.kind === "singleton" ? def.singular : value[def.titleField] || def.singular} is live`, body: `Published by ${req.user?.name || "an editor"}.`, link: adminLink(resourceKey, doc._id, def), permission: "content" });
  triggerDeployHook(`publish:${resourceKey}`);
  return get(resourceKey, doc._id);
}

/** Publishing must not point at missing or unpublished items. */
async function referenceProblems(resourceKey, value) {
  const problems = [];
  const need = async (field, label, refKey, id) => {
    if (!id) return;
    const { Model } = resolve(refKey);
    const ref = await Model.findById(id).select("status").lean();
    if (!ref || ref.status !== "published") problems.push({ path: field, label, message: `${label}: the selected item isn't published yet. Publish it first, or choose another.` });
  };
  if (resourceKey === "projects") await need("collection", "Collection", "project-collections", value.collection);
  if (resourceKey === "gallery") await need("category", "Category", "gallery-categories", value.category);
  if (resourceKey === "blogs") await need("category", "Category", "blog-categories", value.category);
  return problems;
}

export async function unpublish(resourceKey, id, req) {
  const { def, Model } = resolve(resourceKey);
  if (def.kind === "singleton") throw badRequest("This section can't be hidden as a whole. Switch off individual sections instead.");
  const doc = await findById(Model, id);
  if (resourceKey === "pages" && doc.draft?.system && ["contact", "privacy"].includes(doc.draft.key)) {
    throw forbidden("The contact and privacy pages must stay on the website.");
  }
  doc.status = "unpublished";
  doc.hasUnpublishedChanges = true;
  await doc.save();
  await bumpContentVersion();
  await logActivity(req, "unpublished", { resource: resourceKey, resourceId: doc._id, summary: `Removed ${labelOf(def, doc.draft)} from the website` });
  triggerDeployHook(`unpublish:${resourceKey}`);
  return get(resourceKey, doc._id);
}

export async function discardDraft(resourceKey, id, req) {
  const { def, Model } = resolve(resourceKey);
  const doc = def.kind === "singleton" ? await getSingletonDoc(Model) : await findById(Model, id);
  if (!doc.published) throw badRequest("There is no published version to go back to.");
  doc.draft = doc.published;
  doc.markModified("draft");
  doc.hasUnpublishedChanges = doc.status !== "published";
  doc.draftRevision += 1;
  doc.mediaRefs = mediaRefsOf(doc.published);
  await doc.save();
  await logActivity(req, "discarded changes", { resource: resourceKey, resourceId: doc._id, summary: `Discarded unpublished changes to ${labelOf(def, doc.published)}` });
  return get(resourceKey, doc._id);
}

export async function remove(resourceKey, id, req) {
  const { def, Model } = resolve(resourceKey);
  if (def.kind === "singleton") throw forbidden("This section can't be deleted.");
  const doc = await findById(Model, id);
  if (resourceKey === "pages" && doc.draft?.system) throw forbidden("Built-in pages can't be deleted. You can hide them from the menu instead.");
  const inUse = await usageOfRecord(resourceKey, doc._id);
  if (inUse) throw conflict(inUse);
  await Model.deleteOne({ _id: doc._id });
  await bumpContentVersion();
  await logActivity(req, "deleted", { resource: resourceKey, resourceId: doc._id, summary: `Deleted ${labelOf(def, doc.draft)}` });
  if (doc.status === "published") triggerDeployHook(`delete:${resourceKey}`);
  return { id: String(doc._id) };
}

async function usageOfRecord(resourceKey, id) {
  const sid = String(id);
  const check = async (refKey, field, label) => {
    const { Model } = resolve(refKey);
    const n = await Model.countDocuments({ $or: [{ [`draft.${field}`]: sid }, { [`published.${field}`]: sid }] });
    return n ? `This is used by ${n} ${label}${n === 1 ? "" : "s"}. Move ${n === 1 ? "it" : "them"} to another group first.` : null;
  };
  if (resourceKey === "project-collections") return check("projects", "collection", "project");
  if (resourceKey === "gallery-categories") return check("gallery", "category", "gallery image");
  if (resourceKey === "blog-categories") return check("blogs", "category", "article");
  return null;
}

export async function reorder(resourceKey, ids, req) {
  const { def, Model } = resolve(resourceKey);
  if (def.kind === "singleton" || !Array.isArray(ids)) throw badRequest("Nothing to reorder.");
  const valid = ids.filter((x) => mongoose.isValidObjectId(x)).slice(0, 1000);
  await Model.bulkWrite(valid.map((id, i) => ({ updateOne: { filter: { _id: id }, update: { $set: { order: i } } } })));
  await bumpContentVersion();
  await logActivity(req, "reordered", { resource: resourceKey, summary: `Changed the order of ${def.label.toLowerCase()}` });
  return { count: valid.length };
}

export async function versions(resourceKey, id) {
  const { def, Model } = resolve(resourceKey);
  const doc = def.kind === "singleton" ? await getSingletonDoc(Model) : await findById(Model, id);
  const list = await PageVersion.find({ resource: resourceKey, docId: doc._id }).sort({ version: -1 }).limit(50).select("-data").lean();
  return list.map((v) => ({ id: String(v._id), version: v.version, title: v.title, publishedByName: v.publishedByName, createdAt: v.createdAt }));
}

export async function restoreVersion(resourceKey, id, versionId, req) {
  const { def, Model } = resolve(resourceKey);
  const doc = def.kind === "singleton" ? await getSingletonDoc(Model) : await findById(Model, id);
  if (!mongoose.isValidObjectId(versionId)) throw notFound();
  const v = await PageVersion.findOne({ _id: versionId, resource: resourceKey, docId: doc._id }).lean();
  if (!v) throw notFound("That version no longer exists.");
  doc.draft = v.data;
  doc.markModified("draft");
  doc.hasUnpublishedChanges = true;
  doc.draftRevision += 1;
  doc.mediaRefs = mediaRefsOf(v.data, doc.published);
  await doc.save();
  await logActivity(req, "restored version", { resource: resourceKey, resourceId: doc._id, summary: `Restored version ${v.version} of ${labelOf(def, v.data)} as a draft` });
  return get(resourceKey, doc._id);
}

/** Lets an editor duplicate a project / article as a starting point. */
export async function duplicate(resourceKey, id, req) {
  const { def, Model } = resolve(resourceKey);
  if (def.kind === "singleton") throw badRequest("This section can't be duplicated.");
  const doc = await findById(Model, id);
  const copy = structuredClone(plainDoc(doc).draft || {});
  if (def.titleField && typeof copy[def.titleField] === "string") copy[def.titleField] = `${copy[def.titleField]} (copy)`.slice(0, 120);
  if (def.slugField && copy[def.slugField]) copy[def.slugField] = `${copy[def.slugField]}-copy-${Date.now().toString(36).slice(-4)}`;
  if (resourceKey === "pages") {
    delete copy.system;
    delete copy.key;
  }
  return create(resourceKey, copy, req);
}

// ── Site-wide content version (cache busting for the public website) ────────────
export async function bumpContentVersion() {
  return nextSequence("contentVersion");
}

export async function contentVersion() {
  const { Counter } = await import("../models/index.js");
  const c = await Counter.findById("contentVersion").lean();
  return c?.seq || 0;
}

function adminLink(resourceKey, id, def) {
  return def.kind === "singleton" ? `/content/${resourceKey}` : `/content/${resourceKey}/${id}`;
}
