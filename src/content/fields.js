/**
 * Field definitions for CMS content.
 *
 * Every editable resource is described once with these helpers. The same
 * definition is used to:
 *   • validate and clean data on the server (drafts are lenient, publishing
 *     enforces required fields),
 *   • sanitise rich text,
 *   • describe the editing form to the admin app (GET /admin/schemas),
 * so the admin UI and the server can never disagree about a field.
 */
import sanitizeHtml from "sanitize-html";

// ── Field builders ─────────────────────────────────────────────────────────
export const f = {
  text: (label, o = {}) => ({ type: "text", label, max: 300, ...o }),
  textarea: (label, o = {}) => ({ type: "text", multiline: true, label, max: 4000, rows: 4, ...o }),
  richtext: (label, o = {}) => ({ type: "richtext", label, max: 20000, ...o }),
  blocks: (label, o = {}) => ({ type: "blocks", label, ...o }),
  image: (label, o = {}) => ({ type: "image", label, ...o }),
  images: (label, o = {}) => ({ type: "images", label, max: 60, ...o }),
  select: (label, options, o = {}) => ({ type: "select", label, options: options.map(opt), ...o }),
  multiselect: (label, options, o = {}) => ({ type: "multiselect", label, options: options.map(opt), ...o }),
  toggle: (label, o = {}) => ({ type: "toggle", label, ...o }),
  number: (label, o = {}) => ({ type: "number", label, ...o }),
  date: (label, o = {}) => ({ type: "date", label, ...o }),
  link: (label, o = {}) => ({ type: "link", label, ...o }),
  url: (label, o = {}) => ({ type: "url", label, ...o }),
  email: (label, o = {}) => ({ type: "email", label, ...o }),
  phone: (label, o = {}) => ({ type: "phone", label, ...o }),
  slug: (label, o = {}) => ({ type: "slug", label, from: "title", ...o }),
  tags: (label, o = {}) => ({ type: "tags", label, max: 30, ...o }),
  list: (label, fields, o = {}) => ({ type: "list", label, fields, max: 100, ...o }),
  group: (label, fields, o = {}) => ({ type: "group", label, fields, ...o }),
  ref: (label, resource, o = {}) => ({ type: "ref", label, resource, multiple: false, ...o }),
  refs: (label, resource, o = {}) => ({ type: "ref", label, resource, multiple: true, ...o }),
};

function opt(o) {
  return typeof o === "string" ? { value: o, label: o } : o;
}

/** Fields shared by pages / projects / services / blogs for search engines. */
export const seoFields = (o = {}) =>
  f.group(
    "Search engine details",
    {
      title: f.text("Title shown in Google", { max: 80, help: "Keep it under about 60–70 characters. Leave empty to use the page title." }),
      description: f.textarea("Description shown in Google", { max: 300, rows: 3, help: "One or two sentences describing this page. Google shows about 150–160 characters." }),
      image: f.image("Image when shared on WhatsApp / social media", { help: "Best size: 1200 × 630 pixels." }),
      noindex: f.toggle("Hide this page from search engines", { help: "Only switch on for pages you don't want found on Google." }),
      canonical: f.url("Preferred address (advanced)", { help: "Leave empty unless this page duplicates another page on this website.", sameSiteOnly: true }),
    },
    { collapsed: true, ...o }
  );

// ── Content blocks (Page / Blog editor) ───────────────────────────────────────
export const BLOCK_TYPES = {
  heading: { label: "Heading", fields: { text: f.text("Heading text", { required: true, max: 160 }), level: f.select("Size", [{ value: "2", label: "Large" }, { value: "3", label: "Medium" }]) } },
  paragraph: { label: "Paragraph", fields: { html: f.richtext("Text", { required: true }) } },
  image: { label: "Image", fields: { image: f.image("Image", { required: true }), caption: f.text("Caption") } },
  imageText: {
    label: "Image with text",
    fields: { image: f.image("Image", { required: true }), html: f.richtext("Text"), imageSide: f.select("Image position", [{ value: "left", label: "Image on the left" }, { value: "right", label: "Image on the right" }]) },
  },
  twoColumn: { label: "Two columns", fields: { left: f.richtext("Left column"), right: f.richtext("Right column") } },
  fullImage: { label: "Full-width image", fields: { image: f.image("Image", { required: true }), caption: f.text("Caption") } },
  gallery: { label: "Gallery", fields: { images: f.images("Images", { required: true, max: 24 }) } },
  video: { label: "Video", fields: { url: f.url("YouTube, Vimeo or video file link", { required: true, video: true }), caption: f.text("Caption") } },
  button: { label: "Button", fields: { label: f.text("Button text", { required: true, max: 40 }), link: f.link("Opens", { required: true }), style: f.select("Style", [{ value: "dark", label: "Solid" }, { value: "outline", label: "Outline" }]) } },
  quote: { label: "Quote", fields: { text: f.textarea("Quote", { required: true, max: 1200 }), cite: f.text("Who said it") } },
  spacer: { label: "Spacer", fields: { size: f.select("Space", [{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" }]) } },
  features: {
    label: "Feature list",
    fields: { items: f.list("Features", { title: f.text("Title", { required: true, max: 120 }), text: f.textarea("Description", { max: 600, rows: 2 }) }, { titleKey: "title", itemLabel: "feature", max: 24 }) },
  },
};

// ── Sanitising ────────────────────────────────────────────────────────────────
const RICH_OPTIONS = {
  allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "a", "ul", "ol", "li", "h3", "h4", "blockquote"],
  allowedAttributes: { a: ["href", "target", "rel"] },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false,
  transformTags: {
    b: "strong",
    i: "em",
    a: (tagName, attribs) => {
      const external = /^https?:/i.test(attribs.href || "");
      return { tagName: "a", attribs: external ? { href: attribs.href, target: "_blank", rel: "noopener noreferrer" } : { href: attribs.href } };
    },
  },
  exclusiveFilter: (frame) => frame.tag === "a" && !frame.attribs.href,
};

export function sanitizeRich(html) {
  return sanitizeHtml(String(html ?? ""), RICH_OPTIONS).trim();
}

/** Strips every tag (plain text fields). */
export function plain(s) {
  return sanitizeHtml(String(s ?? ""), { allowedTags: [], allowedAttributes: {} })
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

// ── Validation ────────────────────────────────────────────────────────────────
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
const LOCAL_IMAGE_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isSafeLink(v) {
  if (typeof v !== "string" || !v) return false;
  if (v.startsWith("/") && !v.startsWith("//")) return !/[\s<>"']/.test(v);
  if (v.startsWith("#")) return /^#[A-Za-z0-9_-]+$/.test(v);
  if (/^(mailto|tel):/i.test(v)) return !/[\s<>"']/.test(v.replace(/^tel:\+?[\d\s-]+$/i, "tel:ok"));
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function isHttpsUrl(v) {
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Validates `data` against `fields`. Returns { value, errors }.
 * opts.publish → required fields enforced. opts.siteUrl → canonical check.
 */
export function validate(fields, data, opts = {}) {
  const errors = [];
  const value = validateObject(fields, data && typeof data === "object" ? data : {}, "", errors, opts);
  return { value, errors };
}

function validateObject(fields, data, base, errors, opts) {
  const out = {};
  for (const [key, field] of Object.entries(fields)) {
    const path = base ? `${base}.${key}` : key;
    const v = validateField(field, data[key], path, errors, opts);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

function err(errors, path, field, message) {
  errors.push({ path, label: field.label, message });
}

function isEmpty(v) {
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0);
}

function validateField(field, raw, path, errors, opts) {
  const requiredMissing = () => {
    if (opts.publish && field.required) err(errors, path, field, `${field.label} is required.`);
  };
  if (isEmpty(raw) && !["group", "toggle"].includes(field.type)) {
    requiredMissing();
    return field.type === "list" || field.type === "images" || field.type === "tags" || field.type === "multiselect" || field.type === "blocks" || (field.type === "ref" && field.multiple) ? [] : undefined;
  }
  switch (field.type) {
    case "text": {
      let s = plain(raw);
      if (!field.multiline) s = s.replace(/\s+/g, " ");
      if (field.max && s.length > field.max) err(errors, path, field, `${field.label} must be ${field.max} characters or fewer.`);
      if (!s) requiredMissing();
      return s.slice(0, (field.max || 4000) * 2);
    }
    case "richtext": {
      const s = sanitizeRich(raw);
      if (field.max && s.length > field.max) err(errors, path, field, `${field.label} is too long.`);
      if (!plain(s)) requiredMissing();
      return s;
    }
    case "slug": {
      const s = String(raw).trim().toLowerCase();
      if (!SLUG_RE.test(s) || s.length > 90) {
        err(errors, path, field, "Use lowercase letters, numbers and hyphens only (for example: kakkanad-modular-kitchen).");
        return s.replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 90);
      }
      return s;
    }
    case "number": {
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        err(errors, path, field, `${field.label} must be a number.`);
        return undefined;
      }
      if (field.min != null && n < field.min) err(errors, path, field, `${field.label} must be at least ${field.min}.`);
      if (field.max != null && n > field.max) err(errors, path, field, `${field.label} must be at most ${field.max}.`);
      return n;
    }
    case "toggle":
      return raw === undefined ? (field.default ?? false) : raw === true || raw === "true";
    case "date": {
      const s = String(raw).slice(0, 10);
      if (!DATE_RE.test(s) || Number.isNaN(Date.parse(s))) {
        err(errors, path, field, `${field.label} must be a valid date.`);
        return undefined;
      }
      return s;
    }
    case "select": {
      const s = String(raw);
      if (!field.options.some((o) => o.value === s)) {
        err(errors, path, field, `Please choose a valid option for ${field.label}.`);
        return undefined;
      }
      return s;
    }
    case "multiselect": {
      const arr = (Array.isArray(raw) ? raw : [raw]).map(String);
      return [...new Set(arr.filter((s) => field.options.some((o) => o.value === s)))];
    }
    case "tags": {
      const arr = (Array.isArray(raw) ? raw : String(raw).split(","))
        .map((s) => plain(s).slice(0, 40))
        .filter(Boolean);
      return [...new Set(arr)].slice(0, field.max || 30);
    }
    case "link": {
      const s = String(raw).trim();
      if (!isSafeLink(s)) {
        err(errors, path, field, `${field.label}: enter a page on this website (starting with /) or a full web address (https://…).`);
        return undefined;
      }
      return s;
    }
    case "url": {
      const s = String(raw).trim();
      if (!isHttpsUrl(s)) {
        err(errors, path, field, `${field.label} must be a full web address starting with https://`);
        return undefined;
      }
      if (field.sameSiteOnly && opts.siteUrl) {
        try {
          if (new URL(s).host.replace(/^www\./, "") !== new URL(opts.siteUrl).host.replace(/^www\./, "")) {
            err(errors, path, field, `${field.label} must be an address on ${new URL(opts.siteUrl).host}.`);
            return undefined;
          }
        } catch {
          /* ignore */
        }
      }
      return s;
    }
    case "email": {
      const s = String(raw).trim().toLowerCase();
      if (!EMAIL_RE.test(s)) {
        err(errors, path, field, `${field.label} must be a valid email address.`);
        return undefined;
      }
      return s;
    }
    case "phone": {
      const s = String(raw).trim();
      if (!/^\+?[\d\s()-]{7,20}$/.test(s)) {
        err(errors, path, field, `${field.label} must be a valid phone number.`);
        return undefined;
      }
      return s;
    }
    case "image":
      return cleanImage(raw, field, path, errors);
    case "images": {
      const arr = Array.isArray(raw) ? raw : [];
      const out = [];
      arr.slice(0, field.max || 60).forEach((it, i) => {
        const img = cleanImage(it, field, `${path}.${i}`, errors);
        if (img) {
          if (it && it.caption) img.caption = plain(it.caption).slice(0, 200);
          out.push(img);
        }
      });
      if (!out.length) requiredMissing();
      return out;
    }
    case "ref": {
      const arr = (Array.isArray(raw) ? raw : [raw]).map(String).filter((s) => OBJECT_ID_RE.test(s));
      return field.multiple ? [...new Set(arr)] : arr[0];
    }
    case "group": {
      const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
      return validateObject(field.fields, obj, path, errors, opts);
    }
    case "list": {
      const arr = Array.isArray(raw) ? raw : [];
      if (field.max && arr.length > field.max) err(errors, path, field, `${field.label} can have at most ${field.max} items.`);
      return arr.slice(0, field.max || 100).map((it, i) => {
        const obj = it && typeof it === "object" ? it : {};
        const v = validateObject(field.fields, obj, `${path}.${i}`, errors, opts);
        v._key = typeof obj._key === "string" && /^[\w-]{1,40}$/.test(obj._key) ? obj._key : randomKey();
        return v;
      });
    }
    case "blocks": {
      const arr = Array.isArray(raw) ? raw : [];
      return arr.slice(0, 200).flatMap((b, i) => {
        const def = b && BLOCK_TYPES[b.type];
        if (!def) return [];
        const v = validateObject(def.fields, b, `${path}.${i}`, errors, opts);
        return [{ _key: typeof b._key === "string" && /^[\w-]{1,40}$/.test(b._key) ? b._key : randomKey(), type: b.type, ...v }];
      });
    }
    default:
      return undefined;
  }
}

function cleanImage(raw, field, path, errors) {
  if (!raw) return undefined;
  if (typeof raw === "string") raw = OBJECT_ID_RE.test(raw) ? { assetId: raw } : { local: raw };
  const out = {};
  if (raw.assetId && OBJECT_ID_RE.test(String(raw.assetId))) out.assetId = String(raw.assetId);
  else if (raw.local && LOCAL_IMAGE_RE.test(String(raw.local))) out.local = String(raw.local);
  else {
    err(errors, path, field, `${field.label}: please choose an image from the media library.`);
    return undefined;
  }
  if (raw.alt) out.alt = plain(raw.alt).slice(0, 200);
  return out;
}

function randomKey() {
  return Math.random().toString(36).slice(2, 10);
}

/** Collects every media asset id referenced anywhere in a value (usage tracking). */
export function collectAssetIds(value, out = new Set()) {
  if (Array.isArray(value)) value.forEach((v) => collectAssetIds(v, out));
  else if (value && typeof value === "object") {
    if (typeof value.assetId === "string" && OBJECT_ID_RE.test(value.assetId)) out.add(value.assetId);
    for (const v of Object.values(value)) if (v && typeof v === "object") collectAssetIds(v, out);
  }
  return out;
}

/** Schema description sent to the admin app (functions / internals removed). */
export function describeFields(fields) {
  const out = {};
  for (const [k, fd] of Object.entries(fields)) {
    const d = { ...fd };
    if (fd.fields) d.fields = describeFields(fd.fields);
    out[k] = d;
  }
  return out;
}

export function describeBlocks() {
  return Object.fromEntries(Object.entries(BLOCK_TYPES).map(([k, b]) => [k, { label: b.label, fields: describeFields(b.fields) }]));
}
