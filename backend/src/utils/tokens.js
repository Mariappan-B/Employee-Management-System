import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const JWT_ALGORITHM = 'HS256';

/**
 * Signs a short-lived access token. The role is included for convenience only;
 * authorization always re-reads the role from the database.
 */
export function signAccessToken(user) {
  return jwt.sign(
    {
      role: user.role,
      tv: Number(user.token_version || 0)
    },
    env.jwt.secret,
    {
      algorithm: JWT_ALGORITHM,
      subject: String(user.id),
      expiresIn: env.jwt.expiresIn,
      issuer: env.jwt.issuer,
      audience: env.jwt.audience
    }
  );
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.jwt.secret, {
    algorithms: [JWT_ALGORITHM],
    issuer: env.jwt.issuer,
    audience: env.jwt.audience
  });
}

export function createPasswordResetToken() {
  const token = crypto.randomBytes(32).toString('hex');
  return { token, hash: hashPasswordResetToken(token) };
}

export function hashPasswordResetToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function safeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  if (bufferA.length !== bufferB.length || bufferA.length === 0) return false;
  return crypto.timingSafeEqual(bufferA, bufferB);
}

export function randomToken() {
  return crypto.randomBytes(32).toString('hex');
}
