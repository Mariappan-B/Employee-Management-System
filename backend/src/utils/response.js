/**
 * Sends every successful response through the same envelope:
 *   { success: true, message?, data }
 */
export function sendSuccess(res, data = {}, { status = 200, message = undefined } = {}) {
  const payload = { success: true };
  if (message) payload.message = message;
  payload.data = data;
  return res.status(status).json(payload);
}

export function sendError(res, status, message, { code = undefined, details = undefined, requestId = undefined } = {}) {
  const payload = { success: false, message };
  if (code) payload.code = code;
  if (details) payload.errors = details;
  if (requestId) payload.requestId = requestId;
  return res.status(status).json(payload);
}
