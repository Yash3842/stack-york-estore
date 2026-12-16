/**
 * In-memory DAOs. Same method names, arguments and return shapes as the Mongo
 * DAOs in ../mongo, so the services cannot tell them apart. Used for automated
 * tests and for a zero-setup demo (DATA_STORE=memory).
 */
const AppError = require('../../utils/AppError');
const { MemoryCollection } = require('./MemoryStore');
const { SORTS, paging, comparator, dateRange } = require('../queryHelpers');

const strip = ({ passwordHash, codes, ...rest }) => rest;
const ci = (s) => String(s ?? '').toLowerCase();

class MemoryUserDAO {
  constructor() { this.col = new MemoryCollection(); }

  async create(data) {
    const email = data.email.toLowerCase();
    if (this.col.raw().some((u) => u.email === email)) {
      const err = new Error('duplicate key'); err.code = 11000; throw err;
    }
    return strip(this.col.insert({ role: 'customer', ...data, email }));
  }

  async findById(id, { withSecrets = false } = {}) {
    const u = this.col.get(id);
    if (!u) return null;
    return withSecrets ? u : strip(u);
  }

  async findByEmail(email, { withPassword = false } = {}) {
    const [u] = this.col.all((r) => r.email === email.toLowerCase());
    if (!u) return null;
    return withPassword ? u : strip(u);
  }

  async update(id, patch) {
    const u = this.col.patch(id, patch);
    return u ? strip(u) : null;
  }

  async list(filters = {}) {
    const { limit, page, skip } = paging(filters);
    const q = ci(filters.q);
    const rows = this.col.all((u) => (!q || [u.email, u.firstName, u.lastName].some((v) => ci(v).includes(q)))
      && (!filters.role || u.role === filters.role))
      .sort(comparator({ createdAt: -1 }));
    return { users: rows.slice(skip, skip + limit).map(strip), total: rows.length, page, pages: Math.max(Math.ceil(rows.length / limit), 1) };
  }

  async count() { return this.col.rows.size; }
}

class MemoryItemDAO {
  constructor() { this.col = new MemoryCollection(); }

  matches(i, f) {
    if (f.category && i.category !== f.category) return false;
    if (f.brand && !(Array.isArray(f.brand) ? f.brand.includes(i.brand) : i.brand === f.brand)) return false;
    if (f.model && !ci(i.model).startsWith(ci(f.model))) return false;
    if (f.inStock && i.quantity <= 0) return false;
    if (f.featured && !i.featured) return false;
    if (f.minPrice !== undefined && i.price < f.minPrice) return false;
    if (f.maxPrice !== undefined && i.price > f.maxPrice) return false;
    if (f.lowStock !== undefined && i.quantity > f.lowStock) return false;
    if (f.q) {
      const q = ci(f.q);
      if (!['name', 'brand', 'model', 'description', 'category', 'sku'].some((k) => ci(i[k]).includes(q))) return false;
    }
    return true;
  }

  async create(data) {
    if (this.col.raw().some((i) => i.sku === data.sku)) {
      const err = new Error('duplicate key'); err.code = 11000; throw err;
    }
    return this.col.insert({ featured: false, salesCount: 0, ...data });
  }

  async findById(id) { return this.col.get(id); }

  async findByIds(ids) { return this.col.all((i) => ids.includes(i._id)); }

  async findBySku(sku) { return this.col.all((i) => i.sku === sku)[0] || null; }

  async search(filters = {}) {
    const { limit, page, skip } = paging(filters);
    const rows = this.col.all((i) => this.matches(i, filters)).sort(comparator(SORTS[filters.sort] || SORTS['name-asc']));
    const items = filters.all ? rows : rows.slice(skip, skip + limit);
    return { items, total: rows.length, page, pages: Math.max(Math.ceil(rows.length / limit), 1) };
  }

  async distinct(field, filters = {}) {
    const set = new Set(this.col.all((i) => this.matches(i, filters)).map((i) => i[field]).filter(Boolean));
    return [...set].sort((a, b) => a.localeCompare(b));
  }

  async update(id, patch) { return this.col.patch(id, patch); }

  // Node runs this synchronously between awaits, so check-and-decrement is atomic here too.
  async decrementStock(id, qty) {
    const row = this.col.rows.get(id);
    if (!row || row.quantity < qty) return null;
    return this.col.patch(id, { quantity: row.quantity - qty, salesCount: (row.salesCount || 0) + qty });
  }

  async restoreStock(id, qty) {
    const row = this.col.rows.get(id);
    if (!row) return null;
    return this.col.patch(id, { quantity: row.quantity + qty, salesCount: Math.max((row.salesCount || 0) - qty, 0) });
  }

  async adjustStock(id, change) {
    const row = this.col.rows.get(id);
    if (!row || row.quantity + change < 0) return null;
    return this.col.patch(id, { quantity: row.quantity + change });
  }

  async count() { return this.col.rows.size; }
}

class MemoryCartDAO {
  constructor() { this.col = new MemoryCollection(); }

  async findByUser(userId) {
    return this.col.all((c) => c.userId === userId)[0] || { userId, items: [] };
  }

  async save(userId, items) {
    const existing = this.col.raw().find((c) => c.userId === userId);
    if (existing) return this.col.patch(existing._id, { items });
    return this.col.insert({ userId, items });
  }
}

class MemoryOrderDAO {
  constructor() { this.col = new MemoryCollection(); }

  matches(o, f) {
    if (f.userId && o.userId !== f.userId) return false;
    if (f.itemId && !o.items.some((l) => l.itemId === f.itemId)) return false;
    if (f.status && !(Array.isArray(f.status) ? f.status.includes(o.status) : o.status === f.status)) return false;
    if (f.returnRequested && o.returnRequest?.status !== 'requested') return false;
    const range = dateRange(f.from, f.to);
    if (range) {
      const t = new Date(o.createdAt).getTime();
      if (range.$gte && t < range.$gte.getTime()) return false;
      if (range.$lte && t > range.$lte.getTime()) return false;
    }
    return true;
  }

  async create(data) { return this.col.insert({ status: 'paid', ...data }); }

  async findById(id) { return this.col.get(id); }

  async update(id, patch) { return this.col.patch(id, patch); }

  async findByUser(userId, { status = 'paid' } = {}) {
    return this.col.all((o) => o.userId === userId && (Array.isArray(status) ? status.includes(o.status) : o.status === status)).sort(comparator({ createdAt: -1 }));
  }

  async search(filters = {}) {
    const { limit, page, skip } = paging(filters);
    const rows = this.col.all((o) => this.matches(o, filters)).sort(comparator({ createdAt: -1 }));
    const orders = filters.all ? rows : rows.slice(skip, skip + limit);
    return { orders, total: rows.length, page, pages: Math.max(Math.ceil(rows.length / limit), 1) };
  }
}

class MemoryMediaDAO {
  constructor() { this.col = new MemoryCollection(); }

  async create(data) {
    const row = await this.col.insert(data);
    return { _id: row._id, kind: row.kind, mime: row.mime, size: row.size, ownerId: row.ownerId };
  }

  async findById(id) { return this.col.raw().find((m) => m._id === id) || null; }

  async findManyMeta(ids) {
    return this.col.raw().filter((m) => ids.includes(m._id)).map(({ data, ...meta }) => meta);
  }
}

class MemoryReviewDAO {
  constructor() { this.col = new MemoryCollection(); }

  async create(data) {
    if (this.col.raw().some((r) => r.userId === data.userId && r.itemId === data.itemId)) {
      throw AppError.conflict('You have already reviewed this product');
    }
    return this.col.insert(data);
  }

  async findByItem(itemId) {
    return this.col.all((r) => r.itemId === itemId).sort(comparator({ createdAt: -1 }));
  }

  async findByUserAndItem(userId, itemId) {
    return this.col.all((r) => r.userId === userId && r.itemId === itemId)[0] || null;
  }

  async stats(itemIds) {
    const out = {};
    for (const r of this.col.raw()) {
      if (!itemIds.includes(r.itemId)) continue;
      out[r.itemId] ??= { sum: 0, count: 0 };
      out[r.itemId].sum += r.rating;
      out[r.itemId].count += 1;
    }
    return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { average: Math.round((v.sum / v.count) * 10) / 10, count: v.count }]));
  }
}

class MemoryInventoryLogDAO {
  constructor() { this.col = new MemoryCollection(); }

  async create(data) { return this.col.insert(data); }

  async list(filters = {}) {
    const { limit, page, skip } = paging(filters);
    const rows = this.col.all((e) => (!filters.itemId || e.itemId === filters.itemId) && (!filters.reason || e.reason === filters.reason))
      .sort(comparator({ createdAt: -1 }));
    return { entries: rows.slice(skip, skip + limit), total: rows.length, page, pages: Math.max(Math.ceil(rows.length / limit), 1) };
  }
}

module.exports = {
  MemoryUserDAO, MemoryItemDAO, MemoryCartDAO, MemoryOrderDAO, MemoryReviewDAO, MemoryInventoryLogDAO, MemoryMediaDAO,
};
