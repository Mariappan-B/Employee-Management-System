import { validationResult } from 'express-validator';
import { ApiError } from '../utils/errors.js';

/**
 * Converts express-validator results into a single consistent 400 response.
 * All request validation failures go through this middleware.
 */
export function handleValidation(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  const details = result.array().map(error => ({
    field: error.path,
    message: error.msg
  }));

  return next(
    new ApiError(400, details[0]?.message || 'Invalid request payload.', {
      code: 'VALIDATION_ERROR',
      details
    })
  );
}
