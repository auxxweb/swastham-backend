import { LEAD_SOURCES } from "../constants/leads.js";
import { logActivity } from "../services/activity.js";
import * as leads from "../services/leads.js";
import { ok, pageMeta, pageParams } from "../utils/http.js";

export const statuses = async (_req, res) => ok(res, { statuses: await leads.getStatuses(), sources: LEAD_SOURCES });

export const saveStatuses = async (req, res) => {
  const list = await leads.saveStatuses(req.body?.statuses);
  await logActivity(req, "updated lead stages", { resource: "leads" });
  ok(res, { statuses: list }, { message: "Lead stages saved." });
};

export const list = async (req, res) => {
  const p = pageParams(req.query, { defLimit: 25, maxLimit: 200 });
  const { items, total } = await leads.listLeads({ ...req.query, _userId: req.user._id }, p);
  res.set("Cache-Control", "no-store");
  ok(res, items, { meta: pageMeta(total, p) });
};

export const get = async (req, res) => {
  res.set("Cache-Control", "no-store");
  ok(res, await leads.getLeadDetail(req.params.id));
};

export const create = async (req, res) => {
  const r = await leads.createManualLead(req.body || {}, req);
  await logActivity(req, "created lead", { resource: "leads", resourceId: r.lead.id, summary: `Added lead ${r.lead.leadNumber}` });
  ok(res, r, { status: 201, message: "Lead added." });
};

export const update = async (req, res) => {
  const r = await leads.updateLead(req.params.id, req.body || {}, req);
  await logActivity(req, "updated lead", { resource: "leads", resourceId: req.params.id, summary: `Updated lead ${r.lead.leadNumber}` });
  ok(res, r, { message: "Saved." });
};

export const addNote = async (req, res) => ok(res, await leads.addNote(req.params.id, req.body?.text, req), { status: 201, message: "Note added." });
export const deleteNote = async (req, res) => ok(res, await leads.deleteNote(req.params.id, req.params.noteId, req), { message: "Note deleted." });
export const logContact = async (req, res) => ok(res, await leads.logContact(req.params.id, req.body || {}, req), { status: 201, message: "Logged." });

export const remove = async (req, res) => {
  const r = await leads.deleteLead(req.params.id, req);
  await logActivity(req, "deleted lead", { resource: "leads", resourceId: req.params.id });
  ok(res, r, { message: "Lead deleted." });
};

export const exportCsv = async (req, res) => {
  const csv = await leads.exportLeads(req.query);
  await logActivity(req, "exported leads", { resource: "leads", summary: "Exported leads to CSV" });
  res.set("Cache-Control", "no-store");
  res.attachment(`swastam-leads-${new Date().toISOString().slice(0, 10)}.csv`);
  res.type("text/csv; charset=utf-8").send(csv);
};
