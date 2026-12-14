import { ApiError } from '../utils/errors.js';
import { sendError } from '../utils/response.js';

export function notFound(req, res) {
  return sendError(res, 404, 'The requested endpoint was not found.', {
    code: 'ROUTE_NOT_FOUND',
    requestId: req.id
  });
}

function databaseErrorMessage(error) {
  switch (error.code) {
    case 'ER_DUP_ENTRY':
      return { status: 409, message: 'A record with those details already exists.', code: 'DUPLICATE_ENTRY' };
    case 'ER_NO_REFERENCED_ROW_2':
      return { status: 400, message: 'A referenced record does not exist.', code: 'INVALID_REFERENCE' };
    case 'ER_ROW_IS_REFERENCED_2':
      return {
        status: 409,
        message: 'This record is still referenced by other data and cannot be removed.',
        code: 'RECORD_IN_USE'
      };
    case 'ER_DATA_TOO_LONG':
      return { status: 400, message: 'One of the submitted values is too long.', code: 'VALIDATION_ERROR' };
    default:
      return null;
  }
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(error, req, res, next) {
  if (res.headersSent) return;

  let status = 500;
  let message = 'Something went wrong on the server.';
  let code = 'INTERNAL_ERROR';
  let details;

  if (error instanceof ApiError) {
    status = error.status;
    message = error.message;
    code = error.code || code;
    details = error.details;
  } else if (error?.type === 'entity.parse.failed') {
    status = 400;
    message = 'Request body must be valid JSON.';
    code = 'INVALID_JSON';
  } else if (error?.type === 'entity.too.large') {
    status = 413;
    message = 'Request body is too large.';
    code = 'PAYLOAD_TOO_LARGE';
  } else {
    const mapped = databaseErrorMessage(error);
    if (mapped) {
      status = mapped.status;
      message = mapped.message;
      code = mapped.code;
    }
  }

  if (status >= 500) {
    // Never print request bodies, cookies or headers: they may contain secrets.
    console.error(`[${req.id}] ${req.method} ${req.originalUrl} failed:`, {
      name: error?.name,
      message: error?.message,
      stack: error?.stack
    });
  }

  if (status === 429 && !res.getHeader('Retry-After')) {
    const retryAfter = details?.[0]?.retryAfterSeconds;
    if (retryAfter) res.setHeader('Retry-After', String(retryAfter));
  }

  return sendError(res, status, message, {
    code,
    details: Array.isArray(details) && details.length ? details : undefined,
    requestId: req.id
  });
}
