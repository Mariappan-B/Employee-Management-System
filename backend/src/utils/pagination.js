export const MAX_PAGE_SIZE = 100;

export function resolvePagination(query = {}, { defaultLimit = 8, maxLimit = MAX_PAGE_SIZE } = {}) {
  const rawPage = Number(query.page ?? 1);
  const rawLimit = Number(query.limit ?? defaultLimit);

  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;

  return {
    page,
    limit,
    offset: (page - 1) * limit
  };
}

/**
 * Sort keys are mapped through a fixed allowlist so a client can never inject
 * a column name or SQL fragment into ORDER BY.
 */
export function resolveSort(query = {}, allowed, fallback) {
  const candidate = typeof query.sort === 'string' ? query.sort : '';
  const column = Object.prototype.hasOwnProperty.call(allowed, candidate) ? allowed[candidate] : allowed[fallback];
  const order = String(query.order || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  return { column, order };
}

export function paginationMeta({ page, limit, total }) {
  return {
    page,
    limit,
    total,
    pages: Math.max(1, Math.ceil(total / limit))
  };
}
