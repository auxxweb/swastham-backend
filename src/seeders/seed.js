/**
 * Seeds the CMS with the website's existing content, published exactly as the
 * live site shows it today.
 *
 *   npm run seed -w backend               (writes)
 *   npm run seed -w backend -- --dry-run  (validates and reports only)
 *
 * Safety rules:
 *   • A resource is seeded ONLY when it has no documents at all. Anything an
 *     editor created, changed or deleted is never touched or re-created.
 *   • Every record is validated with the same rules as the admin's Publish
 *     button before anything is written; one problem stops the whole run.
 *   • Nothing is invented: data comes from data/fallback.json, which is exported
 *     from the website's own built-in content (npm run export:fallback -w frontend).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "../config/env.js";
import { connectDb, disconnectDb } from "../config/db.js";
import { validate } from "../content/fields.js";
import { getResource } from "../content/resources.js";
import { contentModels, PageVersion } from "../models/index.js";
import { bumpContentVersion } from "../services/content.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DRY = process.argv.includes("--dry-run");
const fb = JSON.parse(fs.readFileSync(path.join(here, "data", "fallback.json"), "utf8"));
const C = fb.content;
const SITE = env.SITE_URL;

// ── Helpers ─────────────────────────────────────────────────────────────────────
const img = (key) => (key ? { local: key } : undefined);
const p = (text) => ({ type: "paragraph", html: `<p>${escapeHtml(text)}</p>` });
const absUrl = (u) => (u && u.startsWith("/") ? `${SITE}${u}` : u);
const slugify = (s) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const italicWords = (arr) => (arr || []).map((i) => i + 1).join(",");
function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
const wa = (ctx) => `https://wa.me/${C.company.whatsapp}?text=${encodeURIComponent(ctx || "Hello Swastam Interiors, I'd like to discuss an interior project.")}`;
const btn = (b) => (b ? { label: b.label, link: b.link === "whatsapp" ? wa() : b.link } : undefined);
/** Legal text: "[Contact]" tokens become links, as on the website. */
const LEGAL_LINKS = { Contact: "/contact/", "Privacy Policy": "/privacy/" };
const legalHtml = (t) => `<p>${escapeHtml(t).replace(/\[([^\]]+)\]/g, (m, label) => (LEGAL_LINKS[label] ? `<a href="${LEGAL_LINKS[label]}">${label}</a>` : label))}</p>`;
const blogLinkLabel = (href) => {
  const fixed = { "/manufacturing/": "Inside our manufacturing", "/contact/": "Book a consultation" };
  if (fixed[href]) return fixed[href];
  const t = href.split("/").filter(Boolean).pop().replace(/-/g, " ");
  return (href.startsWith("/projects/") ? "See projects: " : "Our service: ") + t.charAt(0).toUpperCase() + t.slice(1);
};

const COLLECTION_CATEGORY = {
  "living-room-interiors": "Living Room",
  "modular-kitchens": "Modular Kitchen",
  "bedrooms-dining-areas": "Bedroom",
  "bedroom-interiors": "Bedroom",
  "dining-spaces": "Residential",
  "wardrobes-office-interiors": "Residential",
};
const FIELD_LABELS = [
  ["name", "Your name", true, ""],
  ["phoneNumber", "Phone", true, "+91"],
  ["email", "Email", false, ""],
  ["location", "Project location", false, "e.g. Kakkanad, Kochi"],
  ["projectType", "What are you planning?", false, ""],
  ["propertyType", "Property type", false, ""],
  ["area", "Approximate area", false, "e.g. 1,800 sq.ft / 3 BHK"],
  ["budget", "Budget range", false, ""],
  ["message", "Tell us about your space", false, ""],
];

// ── Plan: every record, in dependency order ─────────────────────────────────────
function plan(ids) {
  const H = C.home;
  const out = [];
  const add = (resource, seedKey, data) => out.push({ resource, seedKey, data });

  add("settings", "settings", {
    company: { name: C.company.name, legalName: C.company.legalName, tagline: C.company.tagline, shortIntro: C.company.shortIntro, vision: C.company.vision, mission: C.company.mission },
    contact: { phones: C.company.phones, whatsapp: C.company.whatsapp, email: C.company.email },
    address: { line: C.company.address.line, city: C.company.address.city, region: C.company.address.region, postalCode: C.company.address.postalCode, full: C.company.address.full, mapsLink: C.company.mapsLink, mapsEmbed: C.company.mapsEmbed },
    social: { instagram: C.company.instagram.url, instagramHandle: C.company.instagram.handle },
    footer: { tagline: C.company.footer.tagline, copyright: C.company.footer.copyright, brochure: absUrl(C.company.brochure) },
    buttons: { headerCta: btn(C.company.headerCta) },
  });
  const navItem = (l) => ({ label: l.label, link: l.to, visible: true, children: [] });
  add("navigation", "navigation", {
    header: C.nav.main.map(navItem),
    secondary: C.nav.secondary.map(({ label, to }) => ({ label, link: to, visible: true })),
    footerServices: C.nav.footerServices.map(({ label, to }) => ({ label, link: to, visible: true })),
    legal: C.nav.legal.map(({ label, to }) => ({ label, link: to, visible: true })),
  });
  add("seo", "seo", { siteName: C.seo.siteName, titleSuffix: C.seo.titleSuffix, defaultDescription: C.seo.defaultDescription, home: { title: H.seo.title, description: H.seo.description }, allowIndexing: true });
  add("forms", "forms", {
    inquiry: {
      enabled: true,
      submitLabel: C.form.submitLabel,
      successMessage: C.form.successMessage,
      notifyEmails: [],
      fields: FIELD_LABELS.map(([key, label, required, placeholder]) => ({ key, label, placeholder, visible: true, required })),
      projectTypes: C.form.projectTypes,
      propertyTypes: C.form.propertyTypes,
      budgetRanges: C.form.budgetRanges,
    },
  });

  C.collections.forEach((c) => add("project-collections", `collection:${c.slug}`, { title: c.title, slug: c.slug, short: c.short, intro: c.intro, cover: img(c.cover) }));
  C.projects.forEach((pr) =>
    add("projects", `project:${pr.slug}`, () => ({
      title: pr.title,
      slug: pr.slug,
      collection: ids[`collection:${pr.collection}`],
      category: pr.slug.includes("infopark") ? "Office" : COLLECTION_CATEGORY[pr.collection] || "Residential",
      location: pr.location,
      client: pr.client,
      area: pr.area,
      duration: pr.duration,
      year: pr.year,
      cover: img(pr.images[0]),
      gallery: pr.images.slice(1).map(img),
    }))
  );
  C.services.forEach((s) =>
    add("services", `service:${s.slug}`, {
      title: s.title,
      slug: s.slug,
      group: s.group,
      summary: s.summary,
      body: s.body.map(p),
      includes: s.includes.map((text) => ({ text })),
      image: img(s.image),
      gallery: s.gallery.map(img),
      seo: { title: s.seoTitle, description: s.seoDescription },
    })
  );
  C.manufacturingStages.forEach((m) => add("manufacturing", `manufacturing:${m.id}`, { title: m.title, short: m.short, detail: m.detail, diagram: m.id, ...(m.photo ? { image: img(m.photo) } : {}) }));
  C.gallery.categories.filter((g) => g.id !== "all").forEach((g) => add("gallery-categories", `gallery-category:${g.id}`, { name: g.label, slug: g.id }));
  C.gallery.items.forEach((g) => add("gallery", `gallery:${g.id}`, () => ({ image: img(g.image), category: ids[`gallery-category:${g.category}`], caption: g.caption, featured: true })));
  C.blogCategories.filter((b) => b !== "All").forEach((b) => add("blog-categories", `blog-category:${slugify(b)}`, { name: b, slug: slugify(b) }));
  C.blogs.forEach((b) =>
    add("blogs", `blog:${b.slug}`, () => ({
      title: b.title,
      slug: b.slug,
      image: img(b.image),
      excerpt: b.excerpt,
      content: b.body.map(p),
      category: ids[`blog-category:${slugify(b.category)}`],
      featured: Boolean(b.featured),
      related: (b.related || []).map((href) => ({ label: blogLinkLabel(href), link: href })),
    }))
  );
  C.testimonials.forEach((t) => add("testimonials", `testimonial:${slugify(t.name)}`, { name: t.name, text: t.quote, role: t.role }));
  C.faqs.forEach((q, i) => add("faqs", `faq:${i + 1}`, { question: q.q, answer: q.a, showOnHomepage: true }));

  for (const [key, title] of Object.entries(fb.pageTitles)) {
    const pg = C.pages[key];
    const data = {
      title,
      slug: key,
      key,
      system: true,
      hero: { eyebrow: pg.hero.eyebrow, heading: pg.hero.heading, intro: pg.hero.intro, image: img(pg.hero.image) },
      showInSitemap: true,
      seo: { title: pg.seo.title, description: pg.seo.description },
      blocks: [],
    };
    if (key === "careers") data.careers = { roles: C.careers.map((r) => ({ title: r.title, location: r.location, team: r.team })) };
    if (key === "privacy" || key === "terms") {
      const doc = C[key];
      data.hero.eyebrow = `Last updated: ${doc.updated}`;
      data.blocks = [{ type: "paragraph", html: `<p><strong>${escapeHtml(doc.intro)}</strong></p>` }, ...doc.sections.flatMap(([h, t]) => [{ type: "heading", text: h, level: "2" }, { type: "paragraph", html: legalHtml(t) }])];
    }
    add("pages", `page:${key}`, data);
  }

  add("homepage", "homepage", () => ({
    sectionOrder: H.sectionOrder.filter((k) => k !== "villa"),
    hero: { visible: true, heading: H.hero.heading, italicWords: italicWords(H.hero.italic), description: H.hero.description, image: img(H.hero.image), primary: btn(H.hero.primary), secondary: btn(H.hero.secondary), align: "left" },
    about: {
      visible: true,
      eyebrow: H.about.eyebrow,
      heading: H.about.heading,
      description: H.about.description,
      supporting: H.about.supporting,
      highlights: C.highlights.map((text) => ({ text })),
      badge: H.about.badge,
      images: H.about.images.map(img),
      button: btn(H.about.button),
    },
    services: { visible: true, eyebrow: H.services.eyebrow, heading: H.services.heading, description: H.services.description, groups: C.serviceGroups.map((g) => ({ eyebrow: g.eyebrow, title: g.title, intro: g.intro, image: img(g.image), items: g.items, link: g.link })) },
    projects: { visible: true, eyebrow: H.projects.eyebrow, heading: H.projects.heading, description: H.projects.description, selected: C.featured.map((f) => ids[`collection:${f.collection}`]).filter(Boolean), count: H.projects.count },
    manufacturing: { visible: true, heading: H.manufacturing.heading, description: H.manufacturing.description, supporting: H.manufacturing.supporting, note: H.manufacturing.note, button: btn(H.manufacturing.button) },
    process: { visible: true, eyebrow: H.process.eyebrow, heading: H.process.heading, description: H.process.description, steps: C.processSteps.map(({ title, text }) => ({ title, text })) },
    why: { visible: true, eyebrow: H.why.eyebrow, heading: H.why.heading, image: img(H.why.image), benefits: C.values.map(({ title, text }) => ({ title, text })) },
    testimonials: { visible: true, eyebrow: H.testimonials.eyebrow, heading: H.testimonials.heading },
    gallery: { visible: true, eyebrow: H.gallery.eyebrow, heading: H.gallery.heading, description: H.gallery.description, count: H.gallery.count },
    faq: { visible: true, eyebrow: H.faq.eyebrow, heading: H.faq.heading, description: H.faq.description, count: H.faq.count },
    cta: { visible: true, eyebrow: H.cta.eyebrow, heading: H.cta.heading, description: H.cta.description, image: img(H.cta.image), primary: btn(H.cta.primary), secondary: btn(H.cta.secondary) },
  }));
  return out;
}

// ── Run ───────────────────────────────────────────────────────────────────────
export async function seed({ dryRun = DRY, log = console.log } = {}) {
  const ids = {};
  const records = plan(ids);
  const resources = [...new Set(records.map((r) => r.resource))];

  // Which resources may be seeded (empty ones only)?
  const seedable = {};
  for (const r of resources) {
    const Model = contentModels[r];
    const def = getResource(r);
    if (def.kind === "singleton") {
      // An empty placeholder (created when someone opened the editor) counts as empty.
      const d = await Model.findOne({ singletonKey: "main" }).lean();
      seedable[r] = !d || (!d.published && Object.keys(d.draft || {}).length === 0);
    } else {
      seedable[r] = (await Model.countDocuments()) === 0;
    }
    // Collect ids of existing seeded records so references still resolve.
    if (!seedable[r]) for (const d of await Model.find({ seedKey: { $type: "string" } }).select("seedKey").lean()) ids[d.seedKey] = String(d._id);
  }

  // Pass 1 — validate everything (references resolved with placeholder ids where needed).
  const problems = [];
  const fakeId = (k) => (ids[k] ??= `aaaaaaaaaaaaaaaaaaaa${String(Object.keys(ids).length).padStart(4, "0")}`);
  const preview = plan(new Proxy(ids, { get: (t, k) => (typeof k === "string" ? (t[k] ?? fakeId(k)) : undefined) }));
  for (const rec of preview) {
    if (!seedable[rec.resource]) continue;
    const data = typeof rec.data === "function" ? rec.data() : rec.data;
    const { errors } = validate(getResource(rec.resource).fields, data, { publish: true, siteUrl: SITE });
    for (const e of errors) problems.push(`${rec.seedKey} → ${e.path}: ${e.message}`);
  }
  for (const k of Object.keys(ids)) if (ids[k].startsWith("aaaaaaaa")) delete ids[k];
  if (problems.length) {
    log(`✗ ${problems.length} problem(s) — nothing was written:\n  ${problems.join("\n  ")}`);
    return { ok: false, problems };
  }

  const summary = {};
  for (const r of resources) summary[r] = seedable[r] ? 0 : "kept (already has content)";
  if (dryRun) {
    for (const rec of records) if (seedable[rec.resource]) summary[rec.resource]++;
    log("Dry run — would seed:", summary);
    return { ok: true, dryRun: true, summary };
  }

  // Pass 2 — write, in order (references resolve to real ids as we go).
  const order = {};
  for (const rec of records) {
    if (!seedable[rec.resource]) continue;
    const def = getResource(rec.resource);
    const Model = contentModels[rec.resource];
    const data = typeof rec.data === "function" ? rec.data() : rec.data;
    const { value } = validate(def.fields, data, { publish: true, siteUrl: SITE });
    const now = new Date();
    const base = { draft: value, published: value, status: "published", hasUnpublishedChanges: false, publishedAt: now, publishedVersion: 1, draftRevision: 1, seedKey: rec.seedKey };
    let doc;
    if (def.kind === "singleton") {
      doc = await Model.findOneAndUpdate({ singletonKey: "main" }, { $set: base }, { upsert: true, new: true });
    } else {
      order[rec.resource] = (order[rec.resource] ?? -1) + 1;
      doc = await Model.create({ ...base, order: order[rec.resource] });
    }
    ids[rec.seedKey] = String(doc._id);
    await PageVersion.create({ resource: rec.resource, docId: doc._id, version: 1, data: value, title: typeof value[def.titleField] === "string" ? value[def.titleField] : def.singular, publishedByName: "Initial import" });
    summary[rec.resource]++;
  }
  await bumpContentVersion();
  log("✓ Seeded:", summary);
  return { ok: true, summary };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    await connectDb();
    const r = await seed();
    process.exitCode = r.ok ? 0 : 1;
  } catch (err) {
    console.error("Seeding failed:", err.message);
    process.exitCode = 1;
  } finally {
    await disconnectDb().catch(() => {});
  }
}
