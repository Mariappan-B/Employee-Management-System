// Tightens the login rate limit for the rate-limit integration test only.
// Imported before ./helpers.js so src/config/env.js picks it up.
process.env.RATE_LIMIT_LOGIN_MAX = '5';
process.env.RATE_LIMIT_LOGIN_WINDOW_MS = '60000';
