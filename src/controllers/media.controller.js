/** Media library: upload (through the server to Cloudinary), metadata, replace, usage and safe delete. */
import mongoose from "mongoose";
import { getResource } from "../content/resources.js";
import { contentModels, MediaAsset } from "../models/index.js";
import { logActivity } from "../services/activity.js";
import { bumpContentVersion } from "../services/content.js";
import { MEDIA_FOLDERS, destroyFile, publicAsset, storeFile } from "../services/media.js";
import { badRequest, conflict, escapeRegex, notFound, ok, pageMeta, pageParams } from "../utils/http.js";
import { logger } from "../utils/logger.js";
import { plain } from "../content/fields.js";

export const folders = async (_req, res) => ok(res, MEDIA_FOLDERS);

export const list = async (req, res) => {
  const p = pageParams(req.query, { defLimit: 40, maxLimit: 120 });
  const q = {};
  if (MEDIA_FOLDERS.includes(req.query.folder)) q.folder = req.query.folder;
  if (["image", "video"].includes(req.query.type)) q.resourceType = req.query.type;
  if (req.query.q) {
    const rx = new RegExp(escapeRegex(String(req.query.q).slice(0, 80)), "i");
    q.$or = [{ title: rx }, { originalName: rx }, { alt: rx }, { tags: rx }];
  }
  const [total, items] = await Promise.all([MediaAsset.countDocuments(q), MediaAsset.find(q).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean()]);
  ok(res, items.map(publicAsset), { meta: pageMeta(total, p) });
};

async function findAsset(id) {
  if (!mongoose.isValidObjectId(id)) throw notFound("This file doesn't exist.");
  const a = await MediaAsset.findById(id);
  if (!a) throw notFound("This file no longer exists.");
  return a;
}

export const get = async (req, res) => ok(res, publicAsset(await findAsset(req.params.id)));

/** Accepts several files. Each one succeeds or fails on its own; failures are reported, never hidden. */
export const upload = async (req, res) => {
  const files = req.files || [];
  if (!files.length) throw badRequest("Please choose at least one file.");
  const folder = String(req.body?.folder || "general");
  const uploaded = [];
  const failed = [];
  for (const file of files) {
    try {
      const stored = await storeFile(file, { folder, user: req.user });
      const title = plain(file.originalname).replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").slice(0, 200);
      const asset = await MediaAsset.create({
        ...stored,
        folder: MEDIA_FOLDERS.includes(folder) ? folder : "general",
        originalName: plain(file.originalname).slice(0, 200),
        title,
        alt: plain(req.body?.alt || "").slice(0, 200),
        uploadedBy: req.user._id,
        uploadedByName: req.user.name,
      });
      uploaded.push(publicAsset(asset));
    } catch (err) {
      if (!err.status) logger.error("Upload failed", { message: err.message, name: file.originalname });
      failed.push({ name: file.originalname, message: err.status ? err.message : "The upload service didn't accept this file. Please try again." });
    }
  }
  if (uploaded.length) await logActivity(req, "uploaded media", { resource: "media", summary: `Uploaded ${uploaded.length} file${uploaded.length === 1 ? "" : "s"}` });
  if (!uploaded.length) throw badRequest(failed.length === 1 ? failed[0].message : "None of the files could be uploaded.", { failed });
  ok(res, { uploaded, failed }, { status: 201, message: failed.length ? `${uploaded.length} uploaded, ${failed.length} failed.` : "Uploaded." });
};

export const update = async (req, res) => {
  const a = await findAsset(req.params.id);
  const b = req.body || {};
  if (b.title !== undefined) a.title = plain(b.title).slice(0, 200);
  if (b.alt !== undefined) a.alt = plain(b.alt).slice(0, 200);
  if (Array.isArray(b.tags)) a.tags = b.tags.map((t) => plain(t).slice(0, 40)).filter(Boolean).slice(0, 20);
  if (b.folder !== undefined && MEDIA_FOLDERS.includes(b.folder)) a.folder = b.folder;
  await a.save();
  await bumpContentVersion(); // alt text may appear on the website
  ok(res, publicAsset(a), { message: "Saved." });
};

/** Replaces the file but keeps the same asset id, so every page using it updates. */
export const replace = async (req, res) => {
  const a = await findAsset(req.params.id);
  const file = req.files?.[0] || req.file;
  if (!file) throw badRequest("Please choose a file.");
  const stored = await storeFile(file, { folder: a.folder, user: req.user, replace: a });
  Object.assign(a, stored, { version: (a.version || 1) + 1, originalName: plain(file.originalname).slice(0, 200) });
  await a.save();
  await bumpContentVersion();
  await logActivity(req, "replaced media", { resource: "media", resourceId: a._id, summary: `Replaced "${a.title || a.originalName}"` });
  ok(res, publicAsset(a), { message: "Replaced. Every page using this file now shows the new version." });
};

export async function usageOf(assetId) {
  const out = [];
  for (const [key, Model] of Object.entries(contentModels)) {
    const docs = await Model.find({ mediaRefs: assetId }).select("draft status singletonKey").limit(50).lean();
    const def = getResource(key);
    for (const d of docs) {
      out.push({ resource: key, resourceLabel: def.label, id: String(d._id), singleton: Boolean(d.singletonKey), title: d.singletonKey ? def.singular : d.draft?.[def.titleField] || def.singular, status: d.status });
    }
  }
  return out;
}

export const usage = async (req, res) => {
  const a = await findAsset(req.params.id);
  ok(res, await usageOf(a._id));
};

export const remove = async (req, res) => {
  const a = await findAsset(req.params.id);
  const used = await usageOf(a._id);
  if (used.length) {
    throw conflict(`This file is used in ${used.length} place${used.length === 1 ? "" : "s"}. Remove it from ${used.length === 1 ? "there" : "those places"} (or use Replace) before deleting.`, { usage: used });
  }
  try {
    await destroyFile(a);
  } catch (err) {
    logger.error("Media delete failed at provider", { message: err.message });
    throw badRequest("The file couldn't be removed from the media service. Nothing was deleted. Please try again.");
  }
  await a.deleteOne();
  await logActivity(req, "deleted media", { resource: "media", resourceId: a._id, summary: `Deleted "${a.title || a.originalName}"` });
  ok(res, { id: String(a._id) }, { message: "Deleted." });
};
