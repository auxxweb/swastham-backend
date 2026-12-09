/**
 * Media storage. Cloudinary in production (uploads go through this server; the
 * API secret never leaves it). A "local" driver stores files in backend/uploads
 * for development without Cloudinary credentials.
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { v2 as cloudinary } from "cloudinary";
import { env, mediaDriver } from "../config/env.js";
import { MediaAsset } from "../models/index.js";
import { badRequest } from "../utils/http.js";

export const MEDIA_FOLDERS = ["branding", "homepage", "projects", "services", "gallery", "manufacturing", "blogs", "testimonials", "videos", "general"];

let cloudinaryReady = false;
function cld() {
  if (!cloudinaryReady) {
    cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET, secure: true });
    cloudinaryReady = true;
  }
  return cloudinary;
}

// ── File type detection (by content, not by the name the browser sent) ───────────
export function sniff(buf) {
  const b = buf.subarray(0, 64);
  const ascii = b.toString("latin1");
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", type: "image", mime: "image/jpeg" };
  if (b.readUInt32BE(0) === 0x89504e47) return { ext: "png", type: "image", mime: "image/png" };
  if (ascii.startsWith("GIF8")) return { ext: "gif", type: "image", mime: "image/gif" };
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return { ext: "webp", type: "image", mime: "image/webp" };
  if (ascii.slice(4, 8) === "ftyp") {
    const brand = ascii.slice(8, 12);
    if (brand === "avif" || brand === "avis") return { ext: "avif", type: "image", mime: "image/avif" };
    if (["isom", "iso2", "mp41", "mp42", "avc1", "M4V ", "dash"].includes(brand)) return { ext: "mp4", type: "video", mime: "video/mp4" };
    if (brand === "qt  ") return { ext: "mov", type: "video", mime: "video/quicktime" };
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: "webm", type: "video", mime: "video/webm" };
  const head = buf.subarray(0, 512).toString("utf8").trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) return { ext: "svg", type: "image", mime: "image/svg+xml" };
  return null;
}

/** Strict SVG policy: rejects anything that could run script or load outside content. */
export function svgProblem(buf) {
  const s = buf.toString("utf8");
  if (/<script|<foreignObject|<iframe|<embed|<object|<use[^>]+href\s*=\s*["']?(?!#)|on[a-z]+\s*=|javascript:|data:text\/html|<!ENTITY|<!DOCTYPE/i.test(s)) {
    return "This SVG contains code or external references and can't be used. Please export it again as a plain SVG or upload a PNG.";
  }
  if (/(?:href|src)\s*=\s*["']?(?:https?:)?\/\//i.test(s)) return "This SVG links to outside files and can't be used.";
  return null;
}

/** Reads width/height from image headers (local driver). */
export function imageSize(buf, ext) {
  try {
    if (ext === "png") return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (ext === "gif") return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    if (ext === "webp") {
      const kind = buf.toString("latin1", 12, 16);
      if (kind === "VP8X") return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (kind === "VP8 ") return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (kind === "VP8L") {
        const bits = buf.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
    }
    if (ext === "jpg") {
      let o = 2;
      while (o < buf.length) {
        if (buf[o] !== 0xff) return {};
        const marker = buf[o + 1];
        const len = buf.readUInt16BE(o + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buf.readUInt16BE(o + 5), width: buf.readUInt16BE(o + 7) };
        o += 2 + len;
      }
    }
  } catch {
    /* unknown */
  }
  return {};
}

export function checkUpload(file, user) {
  const kind = sniff(file.buffer);
  if (!kind) throw badRequest(`"${file.originalname}" isn't a supported file. Please upload JPG, PNG, WebP, AVIF, GIF, MP4 or WebM.`);
  if (kind.ext === "svg") {
    if (user?.role !== "superadmin") throw badRequest("Only a Super Admin can upload SVG files. Please upload a PNG instead.");
    const p = svgProblem(file.buffer);
    if (p) throw badRequest(p);
  }
  const maxBytes = (kind.type === "video" ? 4 : 1) * env.MAX_UPLOAD_MB * 1024 * 1024;
  if (file.size > maxBytes) throw badRequest(`"${file.originalname}" is too large. The limit is ${Math.round(maxBytes / 1048576)} MB.`);
  return kind;
}

const safeFolder = (folder) => (MEDIA_FOLDERS.includes(folder) ? folder : "general");

// ── Drivers ─────────────────────────────────────────────────────────────────────
async function cloudinaryUpload(file, kind, folder, publicId) {
  const result = await new Promise((resolve, reject) => {
    const stream = cld().uploader.upload_stream(
      {
        resource_type: kind.type === "video" ? "video" : "image",
        folder: publicId ? undefined : `${env.CLOUDINARY_ROOT_FOLDER}/${folder}`,
        public_id: publicId || undefined,
        overwrite: Boolean(publicId),
        invalidate: Boolean(publicId),
        unique_filename: true,
        use_filename: false,
      },
      (err, res) => (err ? reject(err) : resolve(res))
    );
    stream.end(file.buffer);
  });
  return {
    provider: "cloudinary",
    publicId: result.public_id,
    url: result.secure_url,
    resourceType: result.resource_type,
    format: result.format,
    width: result.width,
    height: result.height,
    bytes: result.bytes,
    duration: result.duration,
  };
}

const LOCAL_DIR = () => path.join(env.root, "uploads");

async function localUpload(file, kind, folder, publicId) {
  const id = publicId || `${folder}/${crypto.randomBytes(10).toString("hex")}`;
  const rel = `${id}.${kind.ext}`;
  const abs = path.join(LOCAL_DIR(), rel);
  if (!abs.startsWith(LOCAL_DIR())) throw badRequest("Invalid file path.");
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, file.buffer);
  const size = kind.type === "image" ? imageSize(file.buffer, kind.ext) : {};
  return {
    provider: "local",
    publicId: id,
    url: `${env.API_BASE_URL}/uploads/${rel}?v=${Date.now().toString(36)}`,
    resourceType: kind.type,
    format: kind.ext,
    width: size.width,
    height: size.height,
    bytes: file.size,
  };
}

export async function storeFile(file, { folder, user, replace } = {}) {
  const kind = checkUpload(file, user);
  const driver = replace?.provider || mediaDriver();
  if (replace && replace.resourceType !== kind.type) throw badRequest("Please replace an image with an image (or a video with a video).");
  const f = safeFolder(folder);
  if (driver === "cloudinary") return cloudinaryUpload(file, kind, f, replace?.publicId);
  if (replace?.provider === "local") {
    // remove the old file (extension may differ), keep the same id
    await removeLocal(replace);
  }
  return localUpload(file, kind, f, replace?.publicId);
}

async function removeLocal(asset) {
  const dir = path.join(LOCAL_DIR(), path.dirname(asset.publicId));
  const base = path.basename(asset.publicId);
  try {
    for (const name of await fs.readdir(dir)) if (name.startsWith(`${base}.`)) await fs.unlink(path.join(dir, name));
  } catch {
    /* already gone */
  }
}

export async function destroyFile(asset) {
  if (asset.provider === "cloudinary") {
    await cld().uploader.destroy(asset.publicId, { resource_type: asset.resourceType || "image", invalidate: true });
  } else {
    await removeLocal(asset);
  }
}

// ── Hydration: { assetId } → { assetId, url, width, height, alt, … } ────────────────
function walk(value, fn) {
  if (Array.isArray(value)) value.forEach((v) => walk(v, fn));
  else if (value && typeof value === "object") {
    if (typeof value.assetId === "string") fn(value);
    for (const v of Object.values(value)) if (v && typeof v === "object") walk(v, fn);
  }
}

/** Adds url/size/alt to every media reference inside the given values (mutates copies). */
export async function hydrateMedia(...values) {
  const ids = new Set();
  for (const v of values) walk(v, (ref) => ids.add(ref.assetId));
  if (!ids.size) return values;
  const assets = await MediaAsset.find({ _id: { $in: [...ids] } }).lean();
  const byId = new Map(assets.map((a) => [String(a._id), a]));
  for (const v of values) {
    walk(v, (ref) => {
      const a = byId.get(ref.assetId);
      if (!a) {
        ref.missing = true;
        return;
      }
      ref.url = a.url;
      ref.width = a.width;
      ref.height = a.height;
      ref.format = a.format;
      ref.type = a.resourceType;
      ref.provider = a.provider;
      if (!ref.alt && a.alt) ref.alt = a.alt;
    });
  }
  return values;
}

export function publicAsset(a) {
  return {
    id: String(a._id),
    url: a.url,
    provider: a.provider,
    resourceType: a.resourceType,
    format: a.format,
    width: a.width,
    height: a.height,
    bytes: a.bytes,
    duration: a.duration,
    folder: a.folder,
    title: a.title,
    alt: a.alt,
    originalName: a.originalName,
    tags: a.tags,
    uploadedByName: a.uploadedByName,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}
