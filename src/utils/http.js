/** Consistent API responses: { success, message, data, meta } */

export class ApiError extends Error {
  constructor(status, message, { code, details } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (msg, details) => new ApiError(400, msg, { code: "BAD_REQUEST", details });
export const unauthorized = (msg = "Please sign in to continue.") => new ApiError(401, msg, { code: "UNAUTHORIZED" });
export const forbidden = (msg = "You don't have permission to do that.") => new ApiError(403, msg, { code: "FORBIDDEN" });
export const notFound = (msg = "We couldn't find that.") => new ApiError(404, msg, { code: "NOT_FOUND" });
export const conflict = (msg, details) => new ApiError(409, msg, { code: "CONFLICT", details });
export const validationError = (errors, msg = "Some details need your attention.") =>
  new ApiError(422, msg, { code: "VALIDATION", details: { errors } });

export function ok(res, data = null, { message = "OK", meta, status = 200 } = {}) {
  const body = { success: true, message, data };
  if (meta) body.meta = meta;
  return res.status(status).json(body);
}

/** Wraps an async route handler so rejected promises reach the error middleware. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function pageParams(q, { defLimit = 20, maxLimit = 100 } = {}) {
  const page = Math.max(1, Number.parseInt(q.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(q.limit, 10) || defLimit));
  return { page, limit, skip: (page - 1) * limit };
}

export function pageMeta(total, { page, limit }) {
  return { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) };
}

/** Escapes a user string for use inside a RegExp (search boxes). */
export const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
