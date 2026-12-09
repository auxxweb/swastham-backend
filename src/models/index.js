/**
 * Operational models: admin users and sessions, leads (CRM), media library,
 * activity log, notifications, counters and click events.
 */
import mongoose from "mongoose";
import { ROLE_KEYS } from "../constants/roles.js";

const { Schema } = mongoose;
const model = (name, schema, coll) => mongoose.models[name] || mongoose.model(name, schema, coll);

// ── Admin users ───────────────────────────────────────────────────────────────
const adminUserSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 160 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLE_KEYS, required: true, default: "content" },
    active: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: false },
    /** Bumped to invalidate every token issued before (logout everywhere / deactivate). */
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: Date,
    failedLogins: { type: Number, default: 0 },
    lockUntil: Date,
    passwordChangedAt: Date,
    resetTokenHash: { type: String, select: false },
    resetTokenExpires: { type: Date, select: false },
    createdBy: { type: Schema.Types.ObjectId, ref: "AdminUser" },
  },
  { timestamps: true }
);
adminUserSchema.set("toJSON", {
  transform: (_doc, ret) => {
    delete ret.passwordHash;
    delete ret.resetTokenHash;
    delete ret.resetTokenExpires;
    delete ret.__v;
    return ret;
  },
});
export const AdminUser = model("AdminUser", adminUserSchema, "admin_users");

const sessionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "AdminUser", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    family: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
    replacedBy: String,
    userAgent: String,
    ip: String,
  },
  { timestamps: true }
);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 7 });
export const Session = model("Session", sessionSchema, "admin_sessions");

// ── Leads ─────────────────────────────────────────────────────────────────────
const leadSchema = new Schema(
  {
    leadNumber: { type: String, unique: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    projectType: { type: String, maxlength: 80 },
    location: { type: String, maxlength: 120 },
    propertyType: { type: String, maxlength: 80 },
    area: { type: String, maxlength: 80 },
    budget: { type: String, maxlength: 80 },
    message: { type: String, maxlength: 4000 },
    source: { type: String, default: "contact", index: true },
    sourcePage: { type: String, maxlength: 300 },
    sourceForm: { type: String, maxlength: 60 },
    status: { type: String, default: "new", index: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: "AdminUser", index: true },
    followUpAt: { type: Date, index: true },
    lastContactedAt: Date,
    /** Client-generated id so a retried submission never creates a duplicate lead. */
    submissionId: { type: String },
    consent: { type: Boolean, default: true },
    utm: { source: String, medium: String, campaign: String },
    userAgent: { type: String, maxlength: 300, select: false },
    ipHash: { type: String, select: false },
    deletedAt: Date,
  },
  { timestamps: true }
);
leadSchema.index({ submissionId: 1 }, { unique: true, partialFilterExpression: { submissionId: { $type: "string" } } });
leadSchema.index({ createdAt: -1 });
leadSchema.index({ name: "text", phone: "text", email: "text", location: "text", message: "text" });
export const Lead = model("Lead", leadSchema, "leads");

const leadActivitySchema = new Schema(
  {
    lead: { type: Schema.Types.ObjectId, ref: "Lead", required: true, index: true },
    type: { type: String, enum: ["created", "status", "assigned", "followup", "note", "call", "whatsapp", "email", "meeting", "update", "other"], required: true },
    summary: { type: String, maxlength: 500 },
    from: String,
    to: String,
    user: { type: Schema.Types.ObjectId, ref: "AdminUser" },
    userName: String,
  },
  { timestamps: true }
);
export const LeadActivity = model("LeadActivity", leadActivitySchema, "lead_activities");

const leadNoteSchema = new Schema(
  {
    lead: { type: Schema.Types.ObjectId, ref: "Lead", required: true, index: true },
    text: { type: String, required: true, maxlength: 4000 },
    user: { type: Schema.Types.ObjectId, ref: "AdminUser" },
    userName: String,
  },
  { timestamps: true }
);
export const LeadNote = model("LeadNote", leadNoteSchema, "lead_notes");

/** Lead pipeline configuration (custom statuses) and other CRM settings. */
const crmSettingsSchema = new Schema(
  {
    key: { type: String, default: "main", unique: true },
    statuses: [{ key: String, label: String, color: String, closed: Boolean, won: Boolean, _id: false }],
  },
  { timestamps: true }
);
export const CrmSettings = model("CrmSettings", crmSettingsSchema, "crm_settings");

// ── Media library ─────────────────────────────────────────────────────────────
const mediaAssetSchema = new Schema(
  {
    provider: { type: String, enum: ["cloudinary", "local"], required: true },
    publicId: { type: String, required: true },
    url: { type: String, required: true },
    resourceType: { type: String, enum: ["image", "video", "raw"], default: "image", index: true },
    format: String,
    width: Number,
    height: Number,
    bytes: Number,
    duration: Number,
    folder: { type: String, default: "general", index: true },
    originalName: { type: String, maxlength: 200 },
    title: { type: String, maxlength: 200 },
    alt: { type: String, maxlength: 200 },
    tags: [String],
    version: { type: Number, default: 1 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "AdminUser" },
    uploadedByName: String,
  },
  { timestamps: true }
);
mediaAssetSchema.index({ createdAt: -1 });
mediaAssetSchema.index({ title: "text", originalName: "text", alt: "text", tags: "text" });
export const MediaAsset = model("MediaAsset", mediaAssetSchema, "media_assets");

// ── Activity log ──────────────────────────────────────────────────────────────
const activityLogSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "AdminUser", index: true },
    userName: String,
    action: { type: String, required: true },
    resource: { type: String, index: true },
    resourceId: String,
    summary: { type: String, maxlength: 500 },
    meta: Schema.Types.Mixed,
    ip: String,
  },
  { timestamps: true }
);
activityLogSchema.index({ createdAt: -1 });
export const ActivityLog = model("ActivityLog", activityLogSchema, "activity_logs");

// ── Notifications ─────────────────────────────────────────────────────────────
const notificationSchema = new Schema(
  {
    type: { type: String, required: true },
    title: { type: String, required: true, maxlength: 200 },
    body: { type: String, maxlength: 500 },
    link: String,
    /** Who should see it: a permission ("leads", "content") or a specific user. */
    permission: String,
    user: { type: Schema.Types.ObjectId, ref: "AdminUser" },
    readBy: [{ type: Schema.Types.ObjectId, ref: "AdminUser" }],
    /** Prevents duplicate notifications for the same event (retries, repeated jobs). */
    dedupeKey: { type: String },
  },
  { timestamps: true }
);
notificationSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } });
notificationSchema.index({ createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });
export const Notification = model("Notification", notificationSchema, "notifications");

// ── Counters (lead numbers) ───────────────────────────────────────────────────
const counterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } });
export const Counter = model("Counter", counterSchema, "counters");

export async function nextSequence(name) {
  const c = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return c.seq;
}

// ── Click events (WhatsApp / phone taps — anonymous counts only) ────────────────
const clickEventSchema = new Schema({
  day: { type: String, required: true },
  type: { type: String, enum: ["whatsapp", "phone", "email"], required: true },
  page: { type: String, maxlength: 200 },
  count: { type: Number, default: 0 },
});
clickEventSchema.index({ day: 1, type: 1, page: 1 }, { unique: true });
export const ClickEvent = model("ClickEvent", clickEventSchema, "click_events");

export * from "./content.js";
