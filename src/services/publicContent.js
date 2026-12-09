/**
 * Read-only access to PUBLISHED content for the public website.
 *
 * Every response carries `managed`: true once the resource has any record in
 * the CMS. The website uses its built-in (fallback) content for a resource
 * until it is managed, so an empty or unavailable database never empties a page.
 * Drafts are never returned here (preview uses a signed token instead).
 */
import mongoose from "mongoose";
import { getResource } from "../content/resources.js";
import { contentModels } from "../models/index.js";
import { notFound } from "../utils/http.js";
import { hydrateMedia } from "./media.js";

const shape = (doc, data = doc.published) => ({ id: String(doc._id), ...data, updatedAt: doc.publishedAt || doc.updatedAt });

async function refSlugs(resourceKey) {
  const Model = contentModels[resourceKey];
  const docs = await Model.find({ status: "published" }).select("published order").sort({ order: 1 }).lean();
  return new Map(docs.map((d) => [String(d._id), d.published]));
}

/** Adds collection / category slugs and names so the website can build links without extra requests. */
async function withRefs(resourceKey, items) {
  if (resourceKey === "projects") {
    const cols = await refSlugs("project-collections");
    for (const it of items) {
      const c = cols.get(String(it.collection));
      it.collectionSlug = c?.slug || null;
      it.collectionTitle = c?.title || null;
    }
    return items.filter((it) => it.collectionSlug); // a project in an unpublished collection is hidden
  }
  if (resourceKey === "gallery" || resourceKey === "blogs") {
    const cats = await refSlugs(resourceKey === "gallery" ? "gallery-categories" : "blog-categories");
    for (const it of items) {
      const c = cats.get(String(it.category));
      it.categorySlug = c?.slug || null;
      it.categoryName = c?.name || null;
    }
    if (resourceKey === "gallery") return items.filter((it) => it.categorySlug);
  }
  return items;
}

/**
 * A collection takes over from the website's built-in content once something in it
 * has been published (even if later taken off the website). Saving a first draft
 * never empties a section of the live website.
 */
export async function isManaged(resourceKey) {
  const Model = contentModels[resourceKey];
  return Boolean(await Model.exists({ status: { $in: ["published", "unpublished"] } }));
}

export async function publishedSingleton(resourceKey) {
  const Model = contentModels[resourceKey];
  const doc = await Model.findOne({ singletonKey: "main" }).lean();
  if (!doc || !doc.published || doc.status !== "published") return { data: null, managed: false };
  const data = shape(doc);
  await hydrateMedia(data);
  return { data, managed: true };
}

export async function publishedList(resourceKey, { filter } = {}) {
  const Model = contentModels[resourceKey];
  const [managed, docs] = await Promise.all([isManaged(resourceKey), Model.find({ status: "published" }).sort({ order: 1, createdAt: 1 }).lean()]);
  let items = docs.filter((d) => d.published).map((d) => shape(d));
  items = await withRefs(resourceKey, items);
  if (filter) items = items.filter(filter);
  await hydrateMedia(items);
  return { data: items, managed };
}

export async function publishedBySlug(resourceKey, slug, { extra } = {}) {
  const def = getResource(resourceKey);
  const Model = contentModels[resourceKey];
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,120}$/.test(slug)) throw notFound("This page doesn't exist.");
  const doc = await Model.findOne({ status: "published", [`published.${def.slugField}`]: slug, ...(extra || {}) }).lean();
  if (!doc) throw notFound("This page doesn't exist.");
  const [item] = await withRefs(resourceKey, [shape(doc)]);
  if (!item) throw notFound("This page doesn't exist.");
  await hydrateMedia(item);
  return item;
}

/** A page by its address (custom pages) or built-in key (about, contact…). */
export async function publishedPage(slugOrKey) {
  if (typeof slugOrKey !== "string" || !/^[a-z0-9-]{1,120}$/.test(slugOrKey)) throw notFound("This page doesn't exist.");
  const doc = await contentModels.pages
    .findOne({ status: "published", $or: [{ "published.key": slugOrKey, "published.system": true }, { "published.slug": slugOrKey, "published.system": { $ne: true } }] })
    .lean();
  if (!doc) throw notFound("This page doesn't exist.");
  const item = shape(doc);
  await hydrateMedia(item);
  return item;
}

/** Draft data for a signed preview token (admin "Preview" before publishing). */
export async function previewData(resourceKey, id) {
  const def = getResource(resourceKey);
  const Model = contentModels[resourceKey];
  if (!def || !Model) throw notFound();
  const doc = def.kind === "singleton" ? await Model.findOne({ singletonKey: "main" }).lean() : mongoose.isValidObjectId(id) ? await Model.findById(id).lean() : null;
  if (!doc) throw notFound("This draft no longer exists.");
  const [item] = def.kind === "singleton" ? [shape(doc, doc.draft || {})] : await withRefs(resourceKey, [shape(doc, doc.draft || {})]).then((r) => (r.length ? r : [shape(doc, doc.draft || {})]));
  await hydrateMedia(item);
  return { resource: resourceKey, kind: def.kind, path: safePath(def, item), data: item };
}

function safePath(def, item) {
  try {
    return def.publicPath(item, { collectionSlug: item.collectionSlug });
  } catch {
    return "/";
  }
}

/** Every public address for the sitemap. */
export async function sitemapEntries() {
  const out = [{ path: "/", lastmod: null }];
  const add = (path, d) => out.push({ path, lastmod: d.updatedAt });
  const pages = await publishedList("pages");
  for (const p of pages.data) if (p.showInSitemap !== false && !p.seo?.noindex) add(getResource("pages").publicPath(p), p);
  for (const key of ["project-collections", "services", "blogs"]) {
    const r = await publishedList(key);
    for (const d of r.data) if (!d.seo?.noindex) add(getResource(key).publicPath(d), d);
  }
  const projects = await publishedList("projects");
  for (const d of projects.data) if (!d.seo?.noindex) add(getResource("projects").publicPath(d, { collectionSlug: d.collectionSlug }), d);
  const seen = new Set();
  return out.filter((e) => (seen.has(e.path) ? false : seen.add(e.path)));
}
