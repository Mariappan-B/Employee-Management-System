import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 72; // bcrypt only uses the first 72 bytes

const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  'password1234',
  'qwerty123',
  'qwertyuiop',
  'letmein123',
  'welcome123',
  'admin12345',
  'administrator',
  'changeme123',
  'iloveyou123',
  '12345678910',
  'abcd123456'
]);

export function passwordPolicyDescription() {
  return {
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
    requirements: [
      'At least 10 characters',
      'At least one uppercase letter',
      'At least one lowercase letter',
      'At least one number',
      'At least one symbol',
      'Not a commonly used password',
      'Does not contain your name or email address'
    ]
  };
}

/**
 * Returns an array of human readable problems. An empty array means the
 * password satisfies the policy.
 */
export function validatePasswordStrength(password, { email = '', name = '' } = {}) {
  const issues = [];

  if (typeof password !== 'string' || password.length === 0) {
    return ['Password is required.'];
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    issues.push(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_LENGTH) {
    issues.push(`Password must be at most ${PASSWORD_MAX_LENGTH} bytes.`);
  }
  if (!/[A-Z]/.test(password)) issues.push('Password must contain an uppercase letter.');
  if (!/[a-z]/.test(password)) issues.push('Password must contain a lowercase letter.');
  if (!/[0-9]/.test(password)) issues.push('Password must contain a number.');
  if (!/[^A-Za-z0-9]/.test(password)) issues.push('Password must contain a symbol.');
  if (/\s/.test(password)) issues.push('Password must not contain spaces.');
  if (COMMON_PASSWORDS.has(password.toLowerCase())) issues.push('Password is too common.');

  const normalized = password.toLowerCase();
  const emailLocalPart = String(email).split('@')[0]?.toLowerCase() || '';
  if (emailLocalPart.length >= 3 && normalized.includes(emailLocalPart)) {
    issues.push('Password must not contain your email address.');
  }
  const normalizedName = String(name).trim().toLowerCase();
  if (normalizedName.length >= 3 && normalized.includes(normalizedName)) {
    issues.push('Password must not contain your name.');
  }

  return issues;
}

export async function hashPassword(password) {
  return bcrypt.hash(password, env.auth.bcryptRounds);
}

export function verifyPassword(password, passwordHash) {
  if (!passwordHash) return Promise.resolve(false);
  return bcrypt.compare(password, passwordHash);
}

let dummyHashPromise;
/**
 * Compares against a throwaway hash so that logins for unknown accounts take a
 * similar amount of time to logins for known accounts. This reduces user
 * enumeration through timing.
 */
export async function verifyAgainstDummyHash(password) {
  if (!dummyHashPromise) {
    dummyHashPromise = bcrypt.hash(`dummy-${crypto.randomUUID()}`, env.auth.bcryptRounds);
  }
  const dummyHash = await dummyHashPromise;
  await bcrypt.compare(String(password || ''), dummyHash);
  return false;
}

export function isBcryptHash(value) {
  return typeof value === 'string' && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value);
}
