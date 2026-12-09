/**
 * Minimal structured logger (JSON lines in production, readable in development).
 * Never pass secrets, tokens, passwords or full lead records to it.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const configured = (process.env.LOG_LEVEL || (process.env.NODE_ENV === "production" ? "info" : "debug")).toLowerCase();
const threshold = LEVELS[configured] ?? 20;
const json = process.env.NODE_ENV === "production";
const silent = process.env.NODE_ENV === "test" && !process.env.TEST_LOGS;

function write(level, msg, meta) {
  if (silent || LEVELS[level] < threshold) return;
  const out = level === "error" || level === "warn" ? console.error : console.log;
  if (json) out(JSON.stringify({ t: new Date().toISOString(), level, msg, ...meta }));
  else out(`[${level}] ${msg}${meta && Object.keys(meta).length ? " " + JSON.stringify(meta) : ""}`);
}

export const logger = {
  debug: (m, meta) => write("debug", m, meta),
  info: (m, meta) => write("info", m, meta),
  warn: (m, meta) => write("warn", m, meta),
  error: (m, meta) => write("error", m, meta),
};
