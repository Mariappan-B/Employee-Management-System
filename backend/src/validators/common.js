import { body, param, query } from 'express-validator';
import { PASSWORD_MAX_LENGTH, validatePasswordStrength } from '../utils/password.js';
import { EMAIL_MAX_LENGTH, EMAIL_REGEX, NAME_REGEX } from '../utils/validation.js';

export { EMAIL_MAX_LENGTH, EMAIL_REGEX, NAME_REGEX };

export const NAME_MIN_LENGTH = 2;
export const NAME_MAX_LENGTH = 100;

export function nameRule(field = 'name') {
  return body(field)
    .trim()
    .isLength({ min: NAME_MIN_LENGTH, max: NAME_MAX_LENGTH })
    .withMessage(`Name must be between ${NAME_MIN_LENGTH} and ${NAME_MAX_LENGTH} characters.`)
    .matches(NAME_REGEX)
    .withMessage('Name contains unsupported characters.');
}

export const emailRule = body('email')
  .isString()
  .withMessage('Email is required.')
  .trim()
  .isLength({ min: 3, max: EMAIL_MAX_LENGTH })
  .withMessage('Enter a valid email address.')
  .matches(EMAIL_REGEX)
  .withMessage('Enter a valid email address.');

export const loginEmailRule = body('email')
  .isString()
  .withMessage('Email is required.')
  .trim()
  .isLength({ min: 3, max: EMAIL_MAX_LENGTH })
  .withMessage('Enter a valid email address.')
  .matches(EMAIL_REGEX)
  .withMessage('Enter a valid email address.');

export function strongPasswordRule(field = 'password', { includeIdentity = false } = {}) {
  return body(field)
    .isString()
    .withMessage('Password is required.')
    .isLength({ min: 1, max: PASSWORD_MAX_LENGTH })
    .withMessage(`Password must be at most ${PASSWORD_MAX_LENGTH} characters.`)
    .custom((value, { req }) => {
      const identity = includeIdentity
        ? { email: req.body.email || '', name: req.body.name || '' }
        : {};
      const issues = validatePasswordStrength(value, identity);
      if (issues.length) throw new Error(issues[0]);
      return true;
    });
}

export const paginationRules = [
  query('page').optional().isInt({ min: 1 }).withMessage('Page must be at least 1.').toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100.').toInt()
];

export const employeeStatusRule = query('status')
  .optional()
  .isIn(['Active', 'On Leave', 'Inactive'])
  .withMessage('Select a valid employee status.');

export const idParamRule = (name = 'id') =>
  param(name).isInt({ min: 1 }).withMessage(`Invalid ${name}.`).toInt();
