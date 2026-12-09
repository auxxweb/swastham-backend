/**
 * Lead (enquiry) handling: public submission, pipeline statuses, activity
 * history, follow-ups and CSV export. Leads are private — never returned by
 * public endpoints.
 */
import crypto from "node:crypto";
import { env } from "../config/env.js";
import { DEFAULT_LEAD_STATUSES, LEAD_SOURCES, PROTECTED_STATUSES } from "../constants/leads.js";
import { plain } from "../content/fields.js";
import { CrmSettings, FormConfiguration, Lead, LeadActivity, nextSequence } from "../models/index.js";
import { badRequest, validationError } from "../utils/http.js";
import { logger } from "../utils/logger.js";
import { escapeHtml, notify, sendEmail } from "./notify.js";

export async function getStatuses() {
  const s = await CrmSettings.findOne({ key: "main" }).lean();
  return s?.statuses?.length ? s.statuses : DEFAULT_LEAD_STATUSES;
}

/** Saves a custom pipeline. Built-in stages can be renamed but not removed; stages in use can't be removed. */
export async function saveStatuses(list) {
  if (!Array.isArray(list) || !list.length || list.length > 20) throw badRequest("Please keep between 1 and 20 stages.");
  const clean = [];
  const seen = new Set();
  for (const s of list) {
    const label = plain(s.label).slice(0, 40);
    let key = String(s.key || "").trim();
    if (!key) key = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30);
    if (!label || !/^[a-z0-9_]{1,30}$/.test(key) || seen.has(key)) throw badRequest(`"${label || key}" isn't a valid stage name, or it's listed twice.`);
    seen.add(key);
    clean.push({ key, label, color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : "#8a8580", closed: Boolean(s.closed), won: Boolean(s.won) });
  }
  for (const k of PROTECTED_STATUSES) if (!seen.has(k)) throw badRequest(`The "${DEFAULT_LEAD_STATUSES.find((d) => d.key === k).label}" stage is needed by the system and can't be removed (you can rename it).`);
  const current = await getStatuses();
  for (const c of current) {
    if (!seen.has(c.key)) {
      const n = await Lead.countDocuments({ status: c.key, deletedAt: null });
      if (n) throw badRequest(`${n} lead${n === 1 ? " is" : "s are"} still in "${c.label}". Move ${n === 1 ? "it" : "them"} to another stage before removing it.`);
    }
  }
  await CrmSettings.findOneAndUpdate({ key: "main" }, { statuses: clean }, { upsert: true });
  return clean;
}

const LIMITS = { name: 120, phone: 30, email: 160, projectType: 80, location: 120, propertyType: 80, area: 80, budget: 80, message: 4000, sourcePage: 300, sourceForm: 60 };

/** Validates a public enquiry. Returns clean data or throws 422 with friendly messages. */
export async function validatePublicLead(body, formConfig) {
  const errors = [];
  const s = (k) => plain(body?.[k] ?? "").slice(0, LIMITS[k] ?? 200);
  const phoneRaw = s("phoneNumber") || s("phone");
  const data = {
    name: s("name"),
    phone: phoneRaw,
    email: s("email").toLowerCase(),
    projectType: s("projectType"),
    location: s("location"),
    propertyType: s("propertyType"),
    area: s("area"),
    budget: s("budget"),
    message: s("message"),
    sourcePage: s("sourcePage") || s("pageUrl"),
    sourceForm: s("sourceForm") || s("formType") || "contact",
  };
  if (data.name.length < 2) errors.push({ path: "name", message: "Please enter your name." });
  const digits = data.phone.replace(/[\s\-().]/g, "");
  if (!/^\+?\d{8,15}$/.test(digits)) errors.push({ path: "phoneNumber", message: "Please enter a valid phone number." });
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email)) errors.push({ path: "email", message: "Please enter a valid email address." });
  for (const fld of formConfig?.fields || []) {
    const key = fld.key === "phoneNumber" ? "phone" : fld.key;
    if (fld.visible && fld.required && !data[key]) errors.push({ path: fld.key, message: `Please fill in "${fld.label}".` });
  }
  if (errors.length) throw validationError(errors, "Please check the highlighted fields.");
  const source = LEAD_SOURCES.some((x) => x.key === body?.source) ? body.source : guessSource(data);
  const submissionId = typeof body?.submissionId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(body.submissionId) ? body.submissionId : undefined;
  const utm = body?.utm && typeof body.utm === "object" ? { source: plain(body.utm.source).slice(0, 80), medium: plain(body.utm.medium).slice(0, 80), campaign: plain(body.utm.campaign).slice(0, 80) } : undefined;
  return { ...data, source, submissionId, utm };
}

function guessSource(d) {
  if (/\/projects\//.test(d.sourcePage)) return "project";
  if (/\/services\//.test(d.sourcePage)) return "service";
  if (d.sourceForm === "quote") return "quote";
  return "contact";
}

export async function inquiryFormConfig() {
  const doc = await FormConfiguration.findOne({ singletonKey: "main", status: "published" }).lean();
  return doc?.published?.inquiry || null;
}

/**
 * Creates a lead from a public submission. Idempotent: the same submissionId
 * returns the existing lead (no duplicate lead, no duplicate notification).
 */
export async function createPublicLead(body, req) {
  // Honeypot: bots fill the hidden "website" field. Pretend success, store nothing.
  if (body?.website) return { lead: null, duplicate: false, spam: true };
  const form = await inquiryFormConfig();
  if (form && form.enabled === false) throw badRequest("Online enquiries are paused right now. Please call or WhatsApp us.");
  const data = await validatePublicLead(body, form);
  if (data.submissionId) {
    const existing = await Lead.findOne({ submissionId: data.submissionId }).lean();
    if (existing) return { lead: existing, duplicate: true };
  }
  const seq = await nextSequence("lead");
  let lead;
  try {
    lead = await Lead.create({
      ...data,
      leadNumber: `SW-${String(seq).padStart(5, "0")}`,
      status: "new",
      userAgent: String(req.get("user-agent") || "").slice(0, 300),
      ipHash: crypto.createHash("sha256").update(`${req.ip}|${env.COOKIE_SECRET}`).digest("hex").slice(0, 32),
    });
  } catch (err) {
    if (err?.code === 11000 && data.submissionId) {
      const existing = await Lead.findOne({ submissionId: data.submissionId }).lean();
      if (existing) return { lead: existing, duplicate: true };
    }
    throw err;
  }
  await LeadActivity.create({ lead: lead._id, type: "created", summary: `Enquiry received from the website (${data.sourceForm}).` });
  await notify({
    type: "lead",
    title: `New enquiry from ${lead.name}`,
    body: [lead.projectType, lead.location].filter(Boolean).join(" · ") || "Website enquiry",
    link: `/leads/${lead._id}`,
    permission: "leads",
    dedupeKey: `lead:${lead._id}`,
  });
  // Fire-and-forget extras: email + legacy sheet copy. Failures never affect the lead.
  void emailNewLead(lead, form);
  void forwardToLegacySheet(lead);
  return { lead, duplicate: false };
}

async function emailNewLead(lead, form) {
  const to = [...new Set([...(form?.notifyEmails || []), ...env.LEAD_NOTIFY_EMAILS])];
  if (!to.length) return;
  const rows = [
    ["Name", lead.name],
    ["Phone", lead.phone],
    ["Email", lead.email],
    ["Project", lead.projectType],
    ["Location", lead.location],
    ["Property", lead.propertyType],
    ["Area", lead.area],
    ["Budget", lead.budget],
    ["Message", lead.message],
    ["Page", lead.sourcePage],
  ].filter(([, v]) => v);
  const link = `${env.ADMIN_URL}/leads/${lead._id}`;
  await sendEmail({
    to,
    subject: `New enquiry ${lead.leadNumber}: ${lead.name}`,
    text: `${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nOpen in Swastam Studio: ${link}`,
    html: `<p><strong>New enquiry ${escapeHtml(lead.leadNumber)}</strong></p><table>${rows.map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#777">${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join("")}</table><p><a href="${escapeHtml(link)}">Open in Swastam Studio</a></p>`,
  });
}

async function forwardToLegacySheet(lead) {
  if (!env.LEGACY_SHEET_URL || env.isTest) return;
  try {
    await fetch(env.LEGACY_SHEET_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ formType: "contact", submittedAt: lead.createdAt, pageUrl: lead.sourcePage, name: lead.name, email: lead.email, phoneNumber: lead.phone, message: [lead.message, lead.projectType && `Project: ${lead.projectType}`, lead.location && `Location: ${lead.location}`].filter(Boolean).join("\n") }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    logger.warn("Legacy sheet copy failed", { message: err.message });
  }
}

export function leadView(l, { users } = {}) {
  return {
    id: String(l._id),
    leadNumber: l.leadNumber,
    name: l.name,
    phone: l.phone,
    email: l.email,
    projectType: l.projectType,
    location: l.location,
    propertyType: l.propertyType,
    area: l.area,
    budget: l.budget,
    message: l.message,
    source: l.source,
    sourcePage: l.sourcePage,
    sourceForm: l.sourceForm,
    status: l.status,
    assignedTo: l.assignedTo ? String(l.assignedTo._id || l.assignedTo) : null,
    assignedToName: l.assignedTo?.name || users?.get(String(l.assignedTo))?.name || null,
    followUpAt: l.followUpAt,
    lastContactedAt: l.lastContactedAt,
    utm: l.utm,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  };
}

const csvCell = (v) => {
  let s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // formula-injection guard for spreadsheets
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function leadsToCsv(leads, statuses) {
  const label = new Map(statuses.map((s) => [s.key, s.label]));
  const head = ["Lead ID", "Received", "Name", "Phone", "Email", "Project type", "Location", "Property type", "Area", "Budget", "Message", "Status", "Assigned to", "Follow-up", "Source", "Page"];
  const rows = leads.map((l) => [l.leadNumber, l.createdAt, l.name, l.phone, l.email, l.projectType, l.location, l.propertyType, l.area, l.budget, l.message, label.get(l.status) || l.status, l.assignedTo?.name || "", l.followUpAt, l.source, l.sourcePage]);
  return "﻿" + [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}

// ── Admin CRM operations ────────────────────────────────────────────────────────
import mongoose from "mongoose";
import { AdminUser, LeadNote } from "../models/index.js";
import { escapeRegex, notFound } from "../utils/http.js";
import { can } from "../constants/roles.js";

export function leadQuery(q = {}) {
  const query = { deletedAt: null };
  if (q.status) query.status = String(q.status);
  if (q.source) query.source = String(q.source);
  if (q.assignedTo === "me" && q._userId) query.assignedTo = q._userId;
  else if (q.assignedTo === "none") query.assignedTo = null;
  else if (mongoose.isValidObjectId(q.assignedTo)) query.assignedTo = q.assignedTo;
  if (q.projectType) query.projectType = String(q.projectType);
  const from = q.from && !Number.isNaN(Date.parse(q.from)) ? new Date(q.from) : null;
  const to = q.to && !Number.isNaN(Date.parse(q.to)) ? new Date(new Date(q.to).getTime() + 864e5 - 1) : null;
  if (from || to) query.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  if (q.followUp === "due") query.followUpAt = { $lte: new Date() };
  else if (q.followUp === "upcoming") query.followUpAt = { $gt: new Date() };
  if (q.q) {
    const rx = new RegExp(escapeRegex(String(q.q).trim().slice(0, 80)), "i");
    query.$or = [{ name: rx }, { phone: rx }, { email: rx }, { location: rx }, { leadNumber: rx }, { message: rx }];
  }
  return query;
}

const SORTS = { newest: { createdAt: -1 }, oldest: { createdAt: 1 }, followUp: { followUpAt: 1, createdAt: -1 }, name: { name: 1 } };

export async function listLeads(q, { page, limit, skip }) {
  const query = leadQuery(q);
  const [total, items] = await Promise.all([
    Lead.countDocuments(query),
    Lead.find(query).sort(SORTS[q.sort] || SORTS.newest).skip(skip).limit(limit).populate("assignedTo", "name").lean(),
  ]);
  return { items: items.map((l) => leadView(l)), total };
}

async function findLead(id) {
  if (!mongoose.isValidObjectId(id)) throw notFound("This lead doesn't exist.");
  const lead = await Lead.findOne({ _id: id, deletedAt: null }).populate("assignedTo", "name");
  if (!lead) throw notFound("This lead doesn't exist. It may have been deleted.");
  return lead;
}

export async function getLeadDetail(id) {
  const lead = await findLead(id);
  const [notes, activities] = await Promise.all([
    LeadNote.find({ lead: lead._id }).sort({ createdAt: -1 }).lean(),
    LeadActivity.find({ lead: lead._id }).sort({ createdAt: -1 }).limit(200).lean(),
  ]);
  return {
    lead: leadView(lead.toObject()),
    notes: notes.map((n) => ({ id: String(n._id), text: n.text, userName: n.userName, user: n.user ? String(n.user) : null, createdAt: n.createdAt })),
    activities: activities.map((a) => ({ id: String(a._id), type: a.type, summary: a.summary, from: a.from, to: a.to, userName: a.userName, createdAt: a.createdAt })),
  };
}

const EDITABLE = ["name", "phone", "email", "projectType", "location", "propertyType", "area", "budget", "message"];

export async function updateLead(id, body, req) {
  const lead = await findLead(id);
  const statuses = await getStatuses();
  const label = (k) => statuses.find((s) => s.key === k)?.label || k;
  const acts = [];
  const who = { user: req.user._id, userName: req.user.name };

  if (body.status !== undefined && body.status !== lead.status) {
    if (!statuses.some((s) => s.key === body.status)) throw badRequest("Please choose a valid stage.");
    acts.push({ type: "status", summary: `Stage changed from ${label(lead.status)} to ${label(body.status)}.`, from: lead.status, to: body.status });
    lead.status = body.status;
    if (body.status === "contacted") lead.lastContactedAt = new Date();
  }
  if (body.assignedTo !== undefined) {
    const next = body.assignedTo || null;
    const prev = lead.assignedTo ? String(lead.assignedTo._id || lead.assignedTo) : null;
    if (next !== prev) {
      let name = "nobody";
      if (next) {
        if (!mongoose.isValidObjectId(next)) throw badRequest("Please choose a team member.");
        const u = await AdminUser.findOne({ _id: next, active: true }).lean();
        if (!u || !can(u, "leads")) throw badRequest("That team member can't handle leads.");
        name = u.name;
        if (String(u._id) !== String(req.user._id)) {
          await notify({ type: "lead-assigned", title: `Lead ${lead.leadNumber} assigned to you`, body: lead.name, link: `/leads/${lead._id}`, user: u._id, dedupeKey: `assign:${lead._id}:${u._id}:${Date.now()}` });
        }
      }
      acts.push({ type: "assigned", summary: `Assigned to ${name}.` });
      lead.assignedTo = next;
    }
  }
  if (body.followUpAt !== undefined) {
    const d = body.followUpAt ? new Date(body.followUpAt) : null;
    if (d && Number.isNaN(d.getTime())) throw badRequest("Please choose a valid follow-up date.");
    const prev = lead.followUpAt?.getTime() || null;
    if ((d?.getTime() || null) !== prev) {
      acts.push({ type: "followup", summary: d ? `Follow-up set for ${d.toISOString().slice(0, 16).replace("T", " ")} (UTC).` : "Follow-up cleared." });
      lead.followUpAt = d;
    }
  }
  const changed = [];
  for (const k of EDITABLE) {
    if (body[k] === undefined) continue;
    const v = plain(body[k]).slice(0, LIMITS[k] || 200);
    if (k === "name" && v.length < 2) throw validationError([{ path: "name", message: "Please enter a name." }]);
    if (k === "phone" && !/^\+?\d{8,15}$/.test(v.replace(/[\s\-().]/g, ""))) throw validationError([{ path: "phone", message: "Please enter a valid phone number." }]);
    if (k === "email" && v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) throw validationError([{ path: "email", message: "Please enter a valid email address." }]);
    if ((lead[k] || "") !== v) {
      lead[k] = k === "email" ? v.toLowerCase() : v;
      changed.push(k);
    }
  }
  if (changed.length) acts.push({ type: "update", summary: `Updated ${changed.join(", ")}.` });
  if (!acts.length) return getLeadDetail(id);
  await lead.save();
  await LeadActivity.insertMany(acts.map((a) => ({ ...a, lead: lead._id, ...who })));
  return getLeadDetail(id);
}

export async function addNote(id, text, req) {
  const lead = await findLead(id);
  const t = String(text ?? "").trim().slice(0, 4000);
  if (!t) throw validationError([{ path: "text", message: "Please write a note." }]);
  await LeadNote.create({ lead: lead._id, text: t, user: req.user._id, userName: req.user.name });
  await LeadActivity.create({ lead: lead._id, type: "note", summary: t.length > 120 ? `${t.slice(0, 117)}…` : t, user: req.user._id, userName: req.user.name });
  return getLeadDetail(id);
}

export async function deleteNote(id, noteId, req) {
  const lead = await findLead(id);
  if (!mongoose.isValidObjectId(noteId)) throw notFound();
  const note = await LeadNote.findOne({ _id: noteId, lead: lead._id });
  if (!note) throw notFound("This note no longer exists.");
  if (String(note.user) !== String(req.user._id) && req.user.role !== "superadmin") throw badRequest("You can only delete your own notes.");
  await note.deleteOne();
  return getLeadDetail(id);
}

const CONTACT_TYPES = { call: "Phone call", whatsapp: "WhatsApp", email: "Email", meeting: "Meeting / site visit", other: "Other" };

export async function logContact(id, { type, summary }, req) {
  const lead = await findLead(id);
  if (!CONTACT_TYPES[type]) throw badRequest("Please choose how you contacted them.");
  const s = plain(summary).slice(0, 500);
  await LeadActivity.create({ lead: lead._id, type, summary: s || `${CONTACT_TYPES[type]} logged.`, user: req.user._id, userName: req.user.name });
  lead.lastContactedAt = new Date();
  if (lead.status === "new") {
    await LeadActivity.create({ lead: lead._id, type: "status", summary: "Stage changed from New to Contacted.", from: "new", to: "contacted", user: req.user._id, userName: req.user.name });
    lead.status = "contacted";
  }
  await lead.save();
  return getLeadDetail(id);
}

/** Leads added by the team (phone calls, walk-ins). */
export async function createManualLead(body, req) {
  const data = await validatePublicLead({ ...body, phoneNumber: body.phone ?? body.phoneNumber }, null);
  const source = LEAD_SOURCES.some((x) => x.key === body.source) ? body.source : "other";
  const seq = await nextSequence("lead");
  const lead = await Lead.create({ ...data, source, sourceForm: "admin", submissionId: undefined, leadNumber: `SW-${String(seq).padStart(5, "0")}`, status: "new" });
  await LeadActivity.create({ lead: lead._id, type: "created", summary: `Added manually by ${req.user.name}.`, user: req.user._id, userName: req.user.name });
  return getLeadDetail(lead._id);
}

/** Soft delete (kept for records; hidden everywhere). Super Admin only (checked in the route). */
export async function deleteLead(id, req) {
  const lead = await findLead(id);
  lead.deletedAt = new Date();
  await lead.save();
  await LeadActivity.create({ lead: lead._id, type: "other", summary: `Deleted by ${req.user.name}.`, user: req.user._id, userName: req.user.name });
  return { id: String(lead._id) };
}

export async function exportLeads(q) {
  const leads = await Lead.find(leadQuery(q)).sort({ createdAt: -1 }).limit(20000).populate("assignedTo", "name").lean();
  return leadsToCsv(leads, await getStatuses());
}
