import { ActivityLog } from "../models/index.js";
import { logger } from "../utils/logger.js";

/** Records who did what. Never include passwords, tokens or full lead records in meta. */
export async function logActivity(req, action, { resource, resourceId, summary, meta } = {}) {
  try {
    await ActivityLog.create({
      user: req?.user?._id,
      userName: req?.user?.name || "System",
      action,
      resource,
      resourceId: resourceId ? String(resourceId) : undefined,
      summary: summary ? String(summary).slice(0, 500) : undefined,
      meta,
      ip: req?.ip,
    });
  } catch (err) {
    logger.warn("Could not write activity log", { message: err.message });
  }
}
