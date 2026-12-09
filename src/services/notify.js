/**
 * In-app notifications (deduplicated) and optional email via SMTP.
 * Email problems are logged and never break the action that triggered them.
 */
import nodemailer from "nodemailer";
import { env, smtpConfigured } from "../config/env.js";
import { Notification } from "../models/index.js";
import { logger } from "../utils/logger.js";

export async function notify({ type, title, body, link, permission, user, dedupeKey }) {
  try {
    return await Notification.create({ type, title, body, link, permission, user, dedupeKey });
  } catch (err) {
    if (err?.code === 11000) return null; // already notified for this event
    logger.warn("Could not create notification", { message: err.message });
    return null;
  }
}

let transport = null;
function mailer() {
  if (!smtpConfigured) return null;
  transport ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
  return transport;
}

/** Sends an email if SMTP is configured. Resolves to true/false; never throws. */
export async function sendEmail({ to, subject, text, html }) {
  const t = mailer();
  const recipients = (Array.isArray(to) ? to : [to]).filter(Boolean);
  if (!t || !recipients.length) return false;
  try {
    await t.sendMail({ from: env.SMTP_FROM, to: recipients.join(", "), subject, text, html });
    return true;
  } catch (err) {
    logger.warn("Email could not be sent", { message: err.message, subject });
    return false;
  }
}

export const escapeHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
