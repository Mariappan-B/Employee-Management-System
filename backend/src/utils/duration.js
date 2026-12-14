const UNIT_MS = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000
};

/**
 * Parses short duration strings such as "30m", "1h" or "1d" (the same format
 * jsonwebtoken accepts) into milliseconds. Bare numbers are treated as seconds
 * to match jsonwebtoken's behaviour.
 */
export function parseDuration(value, fallbackMs) {
  if (value === undefined || value === null || value === '') return fallbackMs;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) throw new Error(`Invalid duration: ${value}`);
    return value * 1000;
  }

  const text = String(value).trim();
  const match = /^(\d+)\s*(ms|s|m|h|d)?$/i.exec(text);
  if (!match) throw new Error(`Invalid duration: ${text}`);

  const amount = Number(match[1]);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error(`Invalid duration: ${text}`);

  const unit = (match[2] || 's').toLowerCase();
  return amount * UNIT_MS[unit];
}
