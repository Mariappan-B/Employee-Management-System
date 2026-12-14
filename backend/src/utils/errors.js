/**
 * Operational error that is safe to send to API clients. Anything without an
 * explicit status is treated as an internal error and hidden by the error
 * handler.
 */
export class ApiError extends Error {
  constructor(status, message, { code = undefined, details = undefined, cause = undefined } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.expose = status < 500;
  }

  static badRequest(message, options) {
    return new ApiError(400, message, { code: 'VALIDATION_ERROR', ...options });
  }

  static unauthorized(message = 'Please sign in to continue.', options) {
    return new ApiError(401, message, { code: 'AUTH_REQUIRED', ...options });
  }

  static forbidden(message = 'You do not have permission to perform this action.', options) {
    return new ApiError(403, message, { code: 'FORBIDDEN', ...options });
  }

  static notFound(message = 'The requested resource was not found.', options) {
    return new ApiError(404, message, { code: 'NOT_FOUND', ...options });
  }

  static conflict(message, options) {
    return new ApiError(409, message, { code: 'CONFLICT', ...options });
  }

  static tooManyRequests(message = 'Too many requests. Please try again later.', options) {
    return new ApiError(429, message, { code: 'RATE_LIMITED', ...options });
  }
}
