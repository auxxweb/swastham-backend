/**
 * Optional static re-build trigger. The public website updates from the API
 * without a rebuild; re-prerendering only refreshes the static HTML that search
 * engines read (and creates pages for brand-new URLs). Calls are debounced so a
 * burst of publishes causes one build.
 */
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

let timer = null;
const reasons = new Set();

export function triggerDeployHook(reason, delayMs = 90_000) {
  if (!env.DEPLOY_HOOK_URL || env.isTest) return;
  reasons.add(reason);
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const why = [...reasons].join(", ");
    reasons.clear();
    try {
      const isGithub = /api\.github\.com\/repos\/.+\/dispatches$/.test(env.DEPLOY_HOOK_URL);
      const res = await fetch(env.DEPLOY_HOOK_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(env.DEPLOY_HOOK_TOKEN ? { Authorization: `Bearer ${env.DEPLOY_HOOK_TOKEN}` } : {}),
          ...(isGithub ? { Accept: "application/vnd.github+json" } : {}),
        },
        body: JSON.stringify(isGithub ? { event_type: "cms-publish", client_payload: { reason: why } } : { reason: why }),
        signal: AbortSignal.timeout(15_000),
      });
      logger.info("Deploy hook called", { status: res.status });
    } catch (err) {
      logger.warn("Deploy hook failed", { message: err.message });
    }
  }, delayMs);
  timer.unref?.();
}
