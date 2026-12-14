const REDACTED = '[redacted]';
const SENSITIVE_KEY_PATTERN = /pass(word)?|hash|token|secret|authorization|cookie|api[-_]?key|otp|reset/i;
const MAX_STRING_LENGTH = 300;
const MAX_METADATA_BYTES = 4000;

function redactValue(value, depth) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (depth > 4) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 20).map(item => redactValue(item, depth + 1));
  if (typeof value === 'object') {
    const output = {};
    for (const [key, entry] of Object.entries(value)) {
      output[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : redactValue(entry, depth + 1);
    }
    return output;
  }
  return String(value);
}

/**
 * Removes passwords, hashes, tokens and cookies from arbitrary audit metadata
 * and bounds its size before it is stored.
 */
export function sanitizeAuditMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') return null;
  const sanitized = redactValue(metadata, 0);
  let json;
  try {
    json = JSON.stringify(sanitized);
  } catch {
    return null;
  }
  if (json.length > MAX_METADATA_BYTES) {
    return JSON.stringify({ truncated: true });
  }
  return sanitized;
}
