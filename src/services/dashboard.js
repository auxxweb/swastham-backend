/** Dashboard figures. Only real numbers from the database — nothing estimated or invented. */
import { can } from "../constants/roles.js";
import { ActivityLog, ClickEvent, contentModels, Lead, MediaAsset } from "../models/index.js";
import { getStatuses, leadView } from "./leads.js";

const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const daysAgo = (n) => new Date(startOfDay().getTime() - n * 864e5);

export async function dashboard(user) {
  const out = { generatedAt: new Date() };
  if (can(user, "leads")) {
    const live = { deletedAt: null };
    const statuses = await getStatuses();
    const [today, week, month, total, byStatus, due, recent] = await Promise.all([
      Lead.countDocuments({ ...live, createdAt: { $gte: startOfDay() } }),
      Lead.countDocuments({ ...live, createdAt: { $gte: daysAgo(6) } }),
      Lead.countDocuments({ ...live, createdAt: { $gte: daysAgo(29) } }),
      Lead.countDocuments(live),
      Lead.aggregate([{ $match: live }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      Lead.find({ ...live, followUpAt: { $lte: new Date(Date.now() + 864e5) } }).sort({ followUpAt: 1 }).limit(8).populate("assignedTo", "name").lean(),
      Lead.find(live).sort({ createdAt: -1 }).limit(8).populate("assignedTo", "name").lean(),
    ]);
    const counts = Object.fromEntries(byStatus.map((s) => [s._id, s.n]));
    const won = statuses.filter((s) => s.won).reduce((a, s) => a + (counts[s.key] || 0), 0);
    out.leads = {
      today,
      week,
      month,
      total,
      new: counts.new || 0,
      converted: won,
      conversionRate: total ? Math.round((won / total) * 1000) / 10 : 0,
      byStatus: statuses.map((s) => ({ key: s.key, label: s.label, color: s.color, count: counts[s.key] || 0 })),
      followUpsDue: due.map((l) => leadView(l)),
      recent: recent.map((l) => leadView(l)),
    };
  }
  if (can(user, "content")) {
    const keys = ["projects", "services", "blogs", "gallery", "testimonials", "pages"];
    const rows = await Promise.all(
      keys.map(async (k) => {
        const M = contentModels[k];
        const [published, drafts, changes] = await Promise.all([M.countDocuments({ status: "published" }), M.countDocuments({ status: { $ne: "published" } }), M.countDocuments({ hasUnpublishedChanges: true })]);
        return [k, { published, drafts, changes }];
      })
    );
    out.content = Object.fromEntries(rows);
    const pending = [];
    for (const [k, M] of Object.entries(contentModels)) {
      const docs = await M.find({ hasUnpublishedChanges: true }).select("draft status updatedAt singletonKey").sort({ updatedAt: -1 }).limit(5).lean();
      for (const d of docs) pending.push({ resource: k, id: String(d._id), singleton: Boolean(d.singletonKey), title: d.draft?.title || d.draft?.name || d.draft?.question || d.draft?.caption || null, status: d.status, updatedAt: d.updatedAt });
    }
    out.pendingChanges = pending.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10);
    out.media = { total: await MediaAsset.countDocuments() };
  }
  out.recentActivity = await ActivityLog.find(can(user, "activity") ? {} : { user: user._id }).sort({ createdAt: -1 }).limit(10).lean();
  return out;
}

/** Leads per day, by source and by project type, plus WhatsApp / phone taps. */
export async function analytics(user, days = 30) {
  const n = [7, 30, 90, 365].includes(days) ? days : 30;
  const from = daysAgo(n - 1);
  const out = { days: n, from };
  if (can(user, "leads")) {
    const match = { deletedAt: null, createdAt: { $gte: from } };
    const [perDay, bySource, byType, byPage] = await Promise.all([
      Lead.aggregate([{ $match: match }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
      Lead.aggregate([{ $match: match }, { $group: { _id: "$source", n: { $sum: 1 } } }, { $sort: { n: -1 } }]),
      Lead.aggregate([{ $match: match }, { $group: { _id: { $ifNull: ["$projectType", ""] }, n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 12 }]),
      Lead.aggregate([{ $match: match }, { $group: { _id: { $ifNull: ["$sourcePage", ""] }, n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 10 }]),
    ]);
    out.leadsPerDay = fillDays(perDay, n);
    out.bySource = bySource.map((r) => ({ key: r._id, count: r.n }));
    out.byProjectType = byType.map((r) => ({ key: r._id || "Not given", count: r.n }));
    out.byPage = byPage.map((r) => ({ key: r._id || "Unknown", count: r.n }));
  }
  const fromDay = from.toISOString().slice(0, 10);
  const clicks = await ClickEvent.aggregate([{ $match: { day: { $gte: fromDay } } }, { $group: { _id: { type: "$type", day: "$day" }, n: { $sum: "$count" } } }]);
  out.clicks = {
    whatsapp: clicks.filter((c) => c._id.type === "whatsapp").reduce((a, c) => a + c.n, 0),
    phone: clicks.filter((c) => c._id.type === "phone").reduce((a, c) => a + c.n, 0),
    email: clicks.filter((c) => c._id.type === "email").reduce((a, c) => a + c.n, 0),
  };
  return out;
}

function fillDays(rows, n) {
  const map = new Map(rows.map((r) => [r._id, r.n]));
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5);
    const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
    out.push({ day: key, count: map.get(key) || 0 });
  }
  return out;
}
