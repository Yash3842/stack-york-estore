/**
 * Shared, store-independent pieces of the catalog and sales queries, so the
 * Mongo and in-memory DAOs interpret filters and sort orders identically.
 */

const SORTS = {
  'price-asc': { price: 1, name: 1 },
  'price-desc': { price: -1, name: 1 },
  'name-asc': { name: 1 },
  'name-desc': { name: -1 },
  newest: { releaseDate: -1, createdAt: -1, name: 1 },
  popular: { salesCount: -1, name: 1 },
  rating: { salesCount: -1, name: 1 }, // re-sorted by rating in the service
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function paging(filters = {}) {
  const limit = Math.min(Math.max(Number(filters.limit) || 24, 1), 100);
  const page = Math.max(Number(filters.page) || 1, 1);
  return { limit, page, skip: (page - 1) * limit };
}

/** Compare function built from a Mongo-style sort spec, for in-memory sorting. */
function comparator(sortSpec) {
  const keys = Object.entries(sortSpec);
  return (a, b) => {
    for (const [k, dir] of keys) {
      let x = a[k];
      let y = b[k];
      if (x instanceof Date || y instanceof Date) { x = new Date(x).getTime(); y = new Date(y).getTime(); }
      if (typeof x === 'string' && typeof y === 'string') {
        const c = x.localeCompare(y, undefined, { sensitivity: 'base' });
        if (c !== 0) return c * dir;
      } else if (x !== y) {
        return (x > y ? 1 : -1) * dir;
      }
    }
    return 0;
  };
}

/** Converts "to" (YYYY-MM-DD) into the end of that day so it is inclusive. */
function dateRange(from, to) {
  const range = {};
  if (from) range.$gte = new Date(`${from}T00:00:00.000Z`);
  if (to) range.$lte = new Date(`${to}T23:59:59.999Z`);
  return Object.keys(range).length ? range : null;
}

module.exports = { SORTS, escapeRegex, paging, comparator, dateRange };
