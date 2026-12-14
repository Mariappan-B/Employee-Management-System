import dotenv from 'dotenv';
import { parseDuration } from '../utils/duration.js';

// Load once here so that every entry point (server, scripts, tests) gets the
// same configuration. dotenv never overwrites variables that are already set,
// which lets tests and tooling override the file.
dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

const problems = [];

function readInt(name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    problems.push(`${name} must be an integer between ${min} and ${max}.`);
    return fallback;
  }
  return value;
}

function readBool(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const normalized = String(raw).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  problems.push(`${name} must be a boolean (true/false).`);
  return fallback;
}

function readList(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return raw.split(',').map(entry => entry.trim()).filter(Boolean);
}

const port = readInt('PORT', 5000, { min: 1, max: 65535 });
const trustProxy = readInt('TRUST_PROXY', 0, { min: 0, max: 10 });
const dbPort = readInt('DB_PORT', 3306, { min: 1, max: 65535 });
const dbConnectionLimit = readInt('DB_CONNECTION_LIMIT', 10, { min: 1, max: 100 });
const bcryptRounds = readInt('BCRYPT_ROUNDS', 12, { min: 4, max: 15 });
const maxFailedAttempts = readInt('LOGIN_MAX_ATTEMPTS', 5, { min: 3, max: 20 });
const lockMinutes = readInt('LOGIN_LOCK_MINUTES', 15, { min: 1, max: 1440 });
const passwordResetTtlMinutes = readInt('PASSWORD_RESET_TTL_MINUTES', 30, { min: 5, max: 1440 });
const devExposeResetToken = readBool('DEV_EXPOSE_RESET_TOKEN', false);

const rateLimit = {
  api: {
    windowMs: readInt('RATE_LIMIT_API_WINDOW_MS', 15 * 60 * 1000, { min: 1000 }),
    max: readInt('RATE_LIMIT_API_MAX', 600, { min: 10 })
  },
  login: {
    windowMs: readInt('RATE_LIMIT_LOGIN_WINDOW_MS', 15 * 60 * 1000, { min: 1000 }),
    max: readInt('RATE_LIMIT_LOGIN_MAX', 10, { min: 3 })
  },
  register: {
    windowMs: readInt('RATE_LIMIT_REGISTER_WINDOW_MS', 60 * 60 * 1000, { min: 1000 }),
    max: readInt('RATE_LIMIT_REGISTER_MAX', 20, { min: 3 })
  },
  passwordReset: {
    windowMs: readInt('RATE_LIMIT_PASSWORD_RESET_WINDOW_MS', 15 * 60 * 1000, { min: 1000 }),
    max: readInt('RATE_LIMIT_PASSWORD_RESET_MAX', 5, { min: 3 })
  }
};

const jwtSecret = process.env.JWT_SECRET || '';
const weakSecrets = new Set([
  'replace_with_a_long_random_secret',
  'replace_with_a_long_random_secret_at_least_32_characters',
  'changeme',
  'secret',
  'jwt_secret'
]);

if (jwtSecret.length < 32) problems.push('JWT_SECRET must be at least 32 characters long.');
if (weakSecrets.has(jwtSecret.toLowerCase())) problems.push('JWT_SECRET is still set to an example value.');

const clientOrigins = readList('CLIENT_ORIGIN', ['http://localhost:5173']);
if (!clientOrigins.length) problems.push('CLIENT_ORIGIN must contain at least one allowed frontend origin.');
for (const origin of clientOrigins) {
  if (!/^https?:\/\/[^\s/]+$/.test(origin)) {
    problems.push(`CLIENT_ORIGIN entry "${origin}" must be a scheme + host (for example http://localhost:5173).`);
  }
}

const sameSite = String(process.env.COOKIE_SAME_SITE || 'lax').trim().toLowerCase();
if (!['lax', 'strict', 'none'].includes(sameSite)) {
  problems.push('COOKIE_SAME_SITE must be one of: lax, strict, none.');
}

const cookieSecure = readBool('COOKIE_SECURE', isProduction);
if (sameSite === 'none' && !cookieSecure) {
  problems.push('COOKIE_SAME_SITE=none requires COOKIE_SECURE=true (browsers reject insecure cross-site cookies).');
}

if (isProduction) {
  if (!cookieSecure) problems.push('COOKIE_SECURE must be true in production.');
  for (const origin of clientOrigins) {
    if (!origin.startsWith('https://')) problems.push('CLIENT_ORIGIN must use https:// in production.');
  }
}

let jwtExpiresIn = process.env.JWT_EXPIRES_IN || '1h';
let cookieMaxAgeMs;
try {
  cookieMaxAgeMs = parseDuration(jwtExpiresIn, 60 * 60 * 1000);
} catch {
  problems.push('JWT_EXPIRES_IN must be a duration such as 30m, 1h or 1d.');
  jwtExpiresIn = '1h';
  cookieMaxAgeMs = 60 * 60 * 1000;
}

if (problems.length) {
  // Print only the problems, never the resolved values, so secrets cannot leak.
  console.error(`Invalid environment configuration:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

export const env = Object.freeze({
  nodeEnv,
  isProduction,
  isTest,
  port,
  trustProxy,
  clientOrigins: Object.freeze(clientOrigins),
  requestBodyLimit: process.env.REQUEST_BODY_LIMIT || '100kb',
  db: Object.freeze({
    host: process.env.DB_HOST || 'localhost',
    port: dbPort,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    name: process.env.DB_NAME || 'employee_management',
    connectionLimit: dbConnectionLimit
  }),
  jwt: Object.freeze({
    secret: jwtSecret,
    expiresIn: jwtExpiresIn,
    issuer: process.env.JWT_ISSUER || 'employee-management-api',
    audience: process.env.JWT_AUDIENCE || 'employee-management-client'
  }),
  cookie: Object.freeze({
    name: process.env.COOKIE_NAME || 'ems_token',
    secure: cookieSecure,
    sameSite,
    domain: process.env.COOKIE_DOMAIN || undefined,
    maxAgeMs: cookieMaxAgeMs
  }),
  csrf: Object.freeze({
    cookieName: process.env.CSRF_COOKIE_NAME || 'ems_csrf',
    headerName: (process.env.CSRF_HEADER_NAME || 'x-csrf-token').toLowerCase()
  }),
  auth: Object.freeze({
    bcryptRounds,
    maxFailedAttempts,
    lockMinutes,
    passwordResetTtlMinutes,
    devExposeResetToken
  }),
  rateLimit: Object.freeze({
    api: Object.freeze(rateLimit.api),
    login: Object.freeze(rateLimit.login),
    register: Object.freeze(rateLimit.register),
    passwordReset: Object.freeze(rateLimit.passwordReset)
  })
});

export { isProduction, isTest, nodeEnv };
