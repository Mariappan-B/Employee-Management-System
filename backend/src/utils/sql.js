/**
 * Escapes LIKE wildcards so user supplied search text is matched literally
 * instead of being able to broaden a query with % or _.
 */
export function escapeLikePattern(term) {
  return String(term).replace(/[\\%_]/g, character => `\\${character}`);
}

export function likePattern(term) {
  return `%${escapeLikePattern(term)}%`;
}
