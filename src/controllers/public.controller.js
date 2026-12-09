/**
 * Public website API. Read-only published content + enquiry submission.
 * Never returns drafts (except through a signed preview token) or lead data.
 */
import { env } from "../config/env.js";
import { ClickEvent } from "../models/index.js";
import { verifyPreviewToken } from "../services/auth.js";
import { contentVersion } from "../services/content.js";
import { createPublicLead, inquiryFormConfig } from "../services/leads.js";
import { previewData, publishedBySlug, publishedList, publishedPage, publishedSingleton, sitemapEntries } from "../services/publicContent.js";
import { ok, unauthorized } from "../utils/http.js";

/** Short browser cache, longer shared cache with background refresh. */
function cache(res, seconds = 60) {
  res.set("Cache-Control", `public, max-age=${seconds}, s-maxage=${seconds * 2}, stale-while-revalidate=600, stale-if-error=86400`);
}

async function send(res, { data, managed }, extraMeta = {}) {
  cache(res);
  return ok(res, data, { meta: { managed, contentVersion: await contentVersion(), ...extraMeta } });
}

const singleton = (key) => async (_req, res) => send(res, await publishedSingleton(key));
const collection = (key, filterFn) => async (req, res) => send(res, await publishedList(key, { filter: filterFn?.(req) }));
const bySlug = (key) => async (req, res) => {
  cache(res);
  ok(res, await publishedBySlug(key, req.params.slug), { meta: { managed: true, contentVersion: await contentVersion() } });
};

export const version = async (_req, res) => {
  res.set("Cache-Control", "no-cache");
  ok(res, { contentVersion: await contentVersion() });
};

/** Everything the site shell needs in one request: settings, menus, SEO defaults, enquiry form. */
export const site = async (_req, res) => {
  const [settings, navigation, seo, forms] = await Promise.all(["settings", "navigation", "seo", "forms"].map((k) => publishedSingleton(k)));
  cache(res);
  ok(
    res,
    { settings: settings.data, navigation: navigation.data, seo: seo.data, forms: publicForms(forms.data) },
    { meta: { managed: { settings: settings.managed, navigation: navigation.managed, seo: seo.managed, forms: forms.managed }, contentVersion: await contentVersion() } }
  );
};

/** Enquiry form settings without internal fields (notification emails). */
function publicForms(data) {
  if (!data?.inquiry) return data;
  const { notifyEmails: _hidden, ...inquiry } = data.inquiry;
  return { ...data, inquiry };
}

export const homepage = singleton("homepage");
export const settings = singleton("settings");
export const navigation = singleton("navigation");
export const seo = singleton("seo");
export const forms = async (_req, res) => {
  const r = await publishedSingleton("forms");
  return send(res, { data: publicForms(r.data), managed: r.managed });
};

export const page = async (req, res) => {
  cache(res);
  ok(res, await publishedPage(req.params.slug), { meta: { managed: true, contentVersion: await contentVersion() } });
};
export const pages = collection("pages");

export const projects = collection("projects", (req) => {
  const { collection: col, featured, homepage: home, category } = req.query;
  if (!col && !featured && !home && !category) return null;
  return (p) => (!col || p.collectionSlug === col) && (!category || p.category === category) && (featured !== "true" || p.featured) && (home !== "true" || p.showOnHomepage);
});
export const project = async (req, res) => {
  cache(res);
  const item = await publishedBySlug("projects", req.params.slug);
  if (req.params.collection && item.collectionSlug !== req.params.collection) {
    // Wrong collection in the address: still found, tell the site the right address.
    return ok(res, item, { meta: { managed: true, canonicalPath: `/projects/${item.collectionSlug}/${item.slug}/`, contentVersion: await contentVersion() } });
  }
  ok(res, item, { meta: { managed: true, contentVersion: await contentVersion() } });
};
export const projectCollections = collection("project-collections");
export const projectCollection = bySlug("project-collections");

export const services = collection("services", (req) => (req.query.group ? (s) => s.group === req.query.group : null));
export const service = bySlug("services");
export const manufacturing = collection("manufacturing");
export const testimonials = collection("testimonials");
export const faqs = collection("faqs");

export const gallery = async (_req, res) => {
  const [images, categories] = await Promise.all([publishedList("gallery"), publishedList("gallery-categories")]);
  cache(res);
  ok(res, { images: images.data, categories: categories.data }, { meta: { managed: images.managed, contentVersion: await contentVersion() } });
};

export const blogs = async (req, res) => {
  const [posts, categories] = await Promise.all([publishedList("blogs", { filter: req.query.category ? (b) => b.categorySlug === req.query.category : null }), publishedList("blog-categories")]);
  cache(res);
  ok(res, { posts: posts.data, categories: categories.data }, { meta: { managed: posts.managed, contentVersion: await contentVersion() } });
};
export const blog = bySlug("blogs");

export const sitemap = async (req, res) => {
  const entries = await sitemapEntries();
  cache(res, 600);
  if (req.path.endsWith(".xml")) {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries
      .map((e) => `  <url><loc>${env.SITE_URL}${e.path}</loc>${e.lastmod ? `<lastmod>${new Date(e.lastmod).toISOString().slice(0, 10)}</lastmod>` : ""}</url>`)
      .join("\n")}\n</urlset>\n`;
    return res.type("application/xml").send(xml);
  }
  ok(res, entries);
};

/** POST /public/leads (also /contact and /inquiries). */
export const submitLead = async (req, res) => {
  res.set("Cache-Control", "no-store");
  const { lead, duplicate } = await createPublicLead(req.body || {}, req);
  // Only a reference number is returned — never the stored lead.
  ok(res, { reference: lead?.leadNumber || null, duplicate: Boolean(duplicate) }, { status: duplicate ? 200 : 201, message: "Thank you. Our team will contact you shortly." });
};

export const formConfig = async (_req, res) => {
  const f = await inquiryFormConfig();
  cache(res);
  ok(res, f ? publicForms({ inquiry: f }).inquiry : null, { meta: { managed: Boolean(f) } });
};

const EVENT_TYPES = new Set(["whatsapp", "phone", "email"]);
/** Anonymous tap counts (WhatsApp / call / email buttons). No personal data stored. */
export const event = async (req, res) => {
  const type = String(req.body?.type || "");
  if (EVENT_TYPES.has(type)) {
    const page = String(req.body?.page || "/").replace(/[?#].*$/, "").slice(0, 200) || "/";
    const day = new Date().toISOString().slice(0, 10);
    await ClickEvent.updateOne({ day, type, page }, { $inc: { count: 1 } }, { upsert: true });
  }
  res.status(204).end();
};

/** Draft content for the website's preview mode. Requires a signed token from the admin. */
export const preview = async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.set("X-Robots-Tag", "noindex");
  let p;
  try {
    p = verifyPreviewToken(String(req.query.token || ""));
  } catch {
    throw unauthorized("This preview link has expired. Open the preview again from Swastam Studio.");
  }
  ok(res, await previewData(p.resource, p.id));
};

/**
 * Everything the public website needs in one cached request. Each resource
 * carries its own `managed` flag so the site can fall back per resource.
 */
export const bundle = async (_req, res) => {
  const single = ["settings", "navigation", "seo", "forms", "homepage"];
  const lists = ["pages", "projects", "project-collections", "services", "manufacturing", "gallery", "gallery-categories", "blogs", "blog-categories", "testimonials", "faqs"];
  const [s, l, version] = await Promise.all([Promise.all(single.map((k) => publishedSingleton(k))), Promise.all(lists.map((k) => publishedList(k))), contentVersion()]);
  const data = {};
  const managed = {};
  single.forEach((k, i) => {
    data[k] = k === "forms" ? publicForms(s[i].data) : s[i].data;
    managed[k] = s[i].managed;
  });
  lists.forEach((k, i) => {
    data[k] = l[i].data;
    managed[k] = l[i].managed;
  });
  cache(res);
  ok(res, data, { meta: { managed, contentVersion: version, generatedAt: new Date().toISOString() } });
};
