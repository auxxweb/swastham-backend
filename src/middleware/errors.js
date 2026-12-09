import multer from "multer";
import { env } from "../config/env.js";
import { ApiError } from "../utils/http.js";
import { logger } from "../utils/logger.js";

export function notFoundHandler(req, res) {
  res.status(404).json({ success: false, message: "This address doesn't exist on the API.", data: null });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let status = err.status || err.statusCode || 500;
  let message = err.message;
  let code = err.code;
  let details = err.details;

  if (err instanceof multer.MulterError) {
    status = 400;
    message = err.code === "LIMIT_FILE_SIZE" ? `That file is too large (limit ${env.MAX_UPLOAD_MB} MB).` : "There was a problem with the upload.";
    code = "UPLOAD";
  } else if (err?.type === "entity.too.large") {
    status = 413;
    message = "That request is too large.";
  } else if (err?.type === "entity.parse.failed") {
    status = 400;
    message = "The request couldn't be read.";
  } else if (err?.name === "CastError") {
    status = 404;
    message = "We couldn't find that.";
  } else if (err?.code === 11000) {
    status = 409;
    message = "That already exists.";
    code = "DUPLICATE";
  } else if (err?.name === "ValidationError") {
    status = 422;
    message = "Some details need your attention.";
    details = { errors: Object.values(err.errors || {}).map((e) => ({ path: e.path, message: e.message })) };
  } else if (!(err instanceof ApiError) && status >= 500) {
    // Unknown error: log it, but never send internals to the browser.
    logger.error("Unhandled error", { message: err.message, stack: env.isProd ? undefined : err.stack, path: req.originalUrl });
    message = "Something went wrong on our side. Please try again in a moment.";
    code = "SERVER";
  }
  if (status === 401 && req.originalUrl.startsWith("/api/v1/admin/auth/refresh")) code = "SESSION_ENDED";
  res.status(status).json({ success: false, message, code, ...(details ? { details } : {}), data: null });
}
