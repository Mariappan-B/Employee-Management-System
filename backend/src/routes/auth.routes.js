import { Router } from 'express';
import { body } from 'express-validator';
import pool, { withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { authenticate, optionalAuthenticate, toPublicUser } from '../middleware/authenticate.js';
import { issueCsrfToken } from '../middleware/csrf.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { handleValidation } from '../middleware/validate.js';
import { AUDIT_ACTIONS, recordAudit, recordAuditSafe } from '../services/audit.service.js';
import { isRegistrationEnabled } from '../services/settings.service.js';
import { findUserByEmail, USER_SELECT } from '../services/user.service.js';
import { clearAuthCookie, setAuthCookie } from '../utils/cookies.js';
import { ApiError } from '../utils/errors.js';
import {
  hashPassword,
  passwordPolicyDescription,
  verifyAgainstDummyHash,
  verifyPassword
} from '../utils/password.js';
import { sendSuccess } from '../utils/response.js';
import {
  createPasswordResetToken,
  hashPasswordResetToken,
  signAccessToken
} from '../utils/tokens.js';
import {
  emailRule,
  loginEmailRule,
  nameRule,
  strongPasswordRule
} from '../validators/common.js';

const router = Router();

const loginLimiter = createRateLimiter({
  windowMs: env.rateLimit.login.windowMs,
  max: env.rateLimit.login.max,
  keyPrefix: 'login',
  keyGenerator: req => `${req.ip}|${String(req.body?.email || '').trim().toLowerCase()}`,
  message: 'Too many sign-in attempts. Please wait before trying again.'
});

const registerLimiter = createRateLimiter({
  windowMs: env.rateLimit.register.windowMs,
  max: env.rateLimit.register.max,
  keyPrefix: 'register',
  message: 'Too many accounts have been created from this address. Please try again later.'
});

const passwordResetLimiter = createRateLimiter({
  windowMs: env.rateLimit.passwordReset.windowMs,
  max: env.rateLimit.passwordReset.max,
  keyPrefix: 'password-reset',
  keyGenerator: req => `${req.ip}|${String(req.body?.email || '').trim().toLowerCase()}`,
  message: 'Too many password reset requests. Please wait before trying again.'
});

const publicUserColumns = USER_SELECT;

router.get('/csrf', (req, res) => {
  const csrfToken = issueCsrfToken(req, res);
  res.setHeader('Cache-Control', 'no-store');
  return sendSuccess(res, {
    csrfToken,
    cookieName: env.csrf.cookieName,
    headerName: env.csrf.headerName
  });
});

router.get('/config', async (req, res, next) => {
  try {
    const registrationEnabled = await isRegistrationEnabled();
    return sendSuccess(res, {
      registrationEnabled,
      passwordPolicy: passwordPolicyDescription(),
      roles: ['ADMIN', 'USER']
    });
  } catch (error) {
    return next(error);
  }
});

router.post(
  '/register',
  registerLimiter,
  [
    nameRule(),
    emailRule,
    strongPasswordRule('password', { includeIdentity: true })
  ],
  handleValidation,
  async (req, res, next) => {
    try {
      if (!(await isRegistrationEnabled())) {
        throw new ApiError(403, 'Public registration is currently disabled. Please contact an administrator.', {
          code: 'REGISTRATION_DISABLED'
        });
      }

      const name = String(req.body.name).trim();
      const email = String(req.body.email).trim().toLowerCase();
      const passwordHash = await hashPassword(req.body.password);

      const user = await withTransaction(async connection => {
        const [result] = await connection.execute(
          `INSERT INTO users (name, email, password_hash, role, status)
           VALUES (?, ?, ?, 'USER', 'ACTIVE')`,
          [name, email, passwordHash]
        );

        const [rows] = await connection.execute(
          `SELECT ${publicUserColumns} FROM users WHERE id = ?`,
          [result.insertId]
        );

        await recordAudit(
          {
            actorUserId: result.insertId,
            action: AUDIT_ACTIONS.AUTH_REGISTER,
            resourceType: 'user',
            resourceId: result.insertId,
            metadata: { role: 'USER', status: 'ACTIVE' },
            req
          },
          connection
        );

        return rows[0];
      });

      setAuthCookie(res, signAccessToken(user));
      return sendSuccess(
        res,
        { user: toPublicUser(user) },
        { status: 201, message: 'Account created successfully.' }
      );
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') {
        return next(new ApiError(409, 'An account with this email already exists.', { code: 'EMAIL_IN_USE' }));
      }
      return next(error);
    }
  }
);

router.post(
  '/login',
  [loginEmailRule, body('password').isString().withMessage('Password is required.').isLength({ min: 1, max: 200 })],
  handleValidation,
  loginLimiter,
  async (req, res, next) => {
    try {
      const email = String(req.body.email).trim().toLowerCase();
      const password = String(req.body.password);
      const user = await findUserByEmail(email);

      if (!user) {
        await verifyAgainstDummyHash(password);
        await recordAuditSafe({
          action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
          metadata: { email, reason: 'unknown_account' },
          req
        });
        return next(
          new ApiError(401, 'Invalid email or password.', { code: 'INVALID_CREDENTIALS' })
        );
      }

      if (user.status !== 'ACTIVE') {
        await recordAuditSafe({
          actorUserId: user.id,
          action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
          resourceType: 'user',
          resourceId: user.id,
          metadata: { email, reason: `account_${user.status.toLowerCase()}` },
          req
        });
        const message =
          user.status === 'LOCKED'
            ? 'This account is locked. Please contact an administrator.'
            : 'This account is inactive. Please contact an administrator.';
        return next(new ApiError(403, message, { code: `ACCOUNT_${user.status}` }));
      }

      if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 1000)
        );
        await recordAuditSafe({
          actorUserId: user.id,
          action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
          resourceType: 'user',
          resourceId: user.id,
          metadata: { email, reason: 'temporarily_locked' },
          req
        });
        return next(
          new ApiError(423, 'Too many failed sign-in attempts. Please try again later.', {
            code: 'ACCOUNT_TEMPORARILY_LOCKED',
            details: [{ retryAfterSeconds }]
          })
        );
      }

      const passwordMatches = await verifyPassword(password, user.password_hash);

      if (!passwordMatches) {
        const attempts = Number(user.failed_login_attempts || 0) + 1;
        const shouldLock = attempts >= env.auth.maxFailedAttempts;
        const lockedUntil = shouldLock
          ? new Date(Date.now() + env.auth.lockMinutes * 60 * 1000)
          : user.locked_until;

        await withTransaction(async connection => {
          await connection.execute(
            `UPDATE users
             SET failed_login_attempts = ?, last_failed_login_at = NOW(), locked_until = ?
             WHERE id = ?`,
            [attempts, lockedUntil, user.id]
          );
          await recordAudit(
            {
              actorUserId: user.id,
              action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
              resourceType: 'user',
              resourceId: user.id,
              metadata: { email, reason: 'invalid_password', attempts, locked: shouldLock },
              req
            },
            connection
          );
        });

        return next(
          new ApiError(401, 'Invalid email or password.', { code: 'INVALID_CREDENTIALS' })
        );
      }

      const lastLoginAt = new Date();
      await withTransaction(async connection => {
        await connection.execute(
          `UPDATE users
           SET failed_login_attempts = 0, locked_until = NULL, last_login_at = ?
           WHERE id = ?`,
          [lastLoginAt, user.id]
        );
        await recordAudit(
          {
            actorUserId: user.id,
            action: AUDIT_ACTIONS.AUTH_LOGIN_SUCCESS,
            resourceType: 'user',
            resourceId: user.id,
            metadata: { role: user.role },
            req
          },
          connection
        );
      });

      const sessionUser = { ...user, failed_login_attempts: 0, locked_until: null, last_login_at: lastLoginAt };
      setAuthCookie(res, signAccessToken(user));
      issueCsrfToken(req, res);

      return sendSuccess(
        res,
        { user: toPublicUser(sessionUser) },
        { message: 'Welcome back.' }
      );
    } catch (error) {
      return next(error);
    }
  }
);

router.post('/logout', optionalAuthenticate, async (req, res, next) => {
  try {
    if (req.user) {
      await recordAuditSafe({
        actorUserId: req.user.id,
        action: AUDIT_ACTIONS.AUTH_LOGOUT,
        resourceType: 'user',
        resourceId: req.user.id,
        req
      });
    }
    clearAuthCookie(res);
    return sendSuccess(res, {}, { message: 'Logged out successfully.' });
  } catch (error) {
    return next(error);
  }
});

router.get('/me', authenticate, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return sendSuccess(res, { user: toPublicUser(req.user) });
});

router.post(
  '/forgot-password',
  passwordResetLimiter,
  [loginEmailRule],
  handleValidation,
  async (req, res, next) => {
    try {
      const email = String(req.body.email).trim().toLowerCase();
      const user = await findUserByEmail(email);

      // Always return the same response so the endpoint cannot be used to
      // enumerate registered email addresses.
      const genericResponse = () =>
        sendSuccess(
          res,
          {},
          {
            message:
              'If an active account exists for that email address, a password reset link has been created.'
          }
        );

      if (!user || user.status !== 'ACTIVE') return genericResponse();

      const { token, hash } = createPasswordResetToken();
      const expiresAt = new Date(Date.now() + env.auth.passwordResetTtlMinutes * 60 * 1000);

      await withTransaction(async connection => {
        await connection.execute(
          `UPDATE users
           SET password_reset_token_hash = ?, password_reset_expires_at = ?
           WHERE id = ?`,
          [hash, expiresAt, user.id]
        );
        await recordAudit(
          {
            actorUserId: user.id,
            action: AUDIT_ACTIONS.AUTH_PASSWORD_RESET_REQUESTED,
            resourceType: 'user',
            resourceId: user.id,
            metadata: { expiresAt: expiresAt.toISOString() },
            req
          },
          connection
        );
      });

      const payload = {};
      // A production deployment should email this token instead of returning
      // it. Tests and local development can opt in explicitly.
      if (env.isTest || env.auth.devExposeResetToken) {
        payload.resetToken = token;
        payload.expiresAt = expiresAt.toISOString();
      }

      return sendSuccess(res, payload, {
        message:
          'If an active account exists for that email address, a password reset link has been created.'
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/reset-password',
  passwordResetLimiter,
  [
    body('token')
      .isString()
      .withMessage('Reset token is required.')
      .isLength({ min: 64, max: 64 })
      .withMessage('Reset token is invalid.'),
    strongPasswordRule('newPassword')
  ],
  handleValidation,
  async (req, res, next) => {
    try {
      const tokenHash = hashPasswordResetToken(req.body.token);
      const [rows] = await pool.execute(
        `SELECT ${publicUserColumns} FROM users
         WHERE password_reset_token_hash = ?
           AND password_reset_expires_at IS NOT NULL
           AND password_reset_expires_at > NOW()
         LIMIT 1`,
        [tokenHash]
      );

      const user = rows[0];
      if (!user) {
        throw new ApiError(400, 'This password reset link is invalid or has expired.', {
          code: 'INVALID_RESET_TOKEN'
        });
      }

      const passwordHash = await hashPassword(req.body.newPassword);

      await withTransaction(async connection => {
        await connection.execute(
          `UPDATE users
           SET password_hash = ?, password_changed_at = NOW(), token_version = token_version + 1,
               password_reset_token_hash = NULL, password_reset_expires_at = NULL,
               failed_login_attempts = 0, locked_until = NULL
           WHERE id = ?`,
          [passwordHash, user.id]
        );
        await recordAudit(
          {
            actorUserId: user.id,
            action: AUDIT_ACTIONS.AUTH_PASSWORD_RESET_COMPLETED,
            resourceType: 'user',
            resourceId: user.id,
            metadata: { method: 'reset_token' },
            req
          },
          connection
        );
      });

      clearAuthCookie(res);
      return sendSuccess(res, {}, { message: 'Your password has been reset. Please sign in.' });
    } catch (error) {
      return next(error);
    }
  }
);

router.get('/password-policy', (req, res) => {
  return sendSuccess(res, { passwordPolicy: passwordPolicyDescription() });
});

export default router;
