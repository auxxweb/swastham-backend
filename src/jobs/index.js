import { remindDueFollowUps } from "./followUps.js";
import { logger } from "../utils/logger.js";

let timer = null;

export function startJobs() {
  if (timer) return;
  const run = () => remindDueFollowUps().catch((err) => logger.warn("Follow-up job failed", { message: err.message }));
  run();
  timer = setInterval(run, 10 * 60e3);
  timer.unref();
}

export function stopJobs() {
  clearInterval(timer);
  timer = null;
}
