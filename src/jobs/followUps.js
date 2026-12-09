/** Reminds the team about follow-ups that are due (in-app notification, plus email when SMTP is set). */
import { AdminUser, Lead } from "../models/index.js";
import { getStatuses } from "../services/leads.js";
import { notify, sendEmail } from "../services/notify.js";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

export async function remindDueFollowUps(now = new Date()) {
  const closed = (await getStatuses()).filter((s) => s.closed).map((s) => s.key);
  const due = await Lead.find({ deletedAt: null, followUpAt: { $lte: now, $gte: new Date(now.getTime() - 7 * 864e5) }, status: { $nin: closed } })
    .limit(200)
    .lean();
  let sent = 0;
  for (const lead of due) {
    const key = `followup:${lead._id}:${new Date(lead.followUpAt).getTime()}`;
    const n = await notify({
      type: "follow-up",
      title: `Follow up with ${lead.name}`,
      body: `${lead.leadNumber}${lead.projectType ? ` · ${lead.projectType}` : ""}`,
      link: `/leads/${lead._id}`,
      ...(lead.assignedTo ? { user: lead.assignedTo } : { permission: "leads" }),
      dedupeKey: key,
    });
    if (!n) continue; // already reminded
    sent++;
    if (lead.assignedTo) {
      const u = await AdminUser.findById(lead.assignedTo).lean();
      if (u?.active) {
        await sendEmail({ to: u.email, subject: `Follow-up due: ${lead.name} (${lead.leadNumber})`, text: `A follow-up is due for ${lead.name}.\n\nOpen in Swastam Studio: ${env.ADMIN_URL}/leads/${lead._id}` });
      }
    }
  }
  if (sent) logger.info("Follow-up reminders sent", { count: sent });
  return sent;
}
