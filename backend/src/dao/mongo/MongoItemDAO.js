/** ItemDAO backed by MongoDB. Stock changes are atomic so two buyers can never oversell. */
const { Item } = require('../../models');
const { SORTS, escapeRegex, paging } = require('../queryHelpers');

function buildWhere(f = {}) {
  const where = {};
  if (f.category) where.category = f.category;
  if (f.brand) where.brand = Array.isArray(f.brand) ? { $in: f.brand } : f.brand;
  if (f.model) where.model = new RegExp(`^${escapeRegex(f.model)}`, 'i');
  if (f.inStock) where.quantity = { $gt: 0 };
  if (f.featured) where.featured = true;
  if (f.minPrice !== undefined || f.maxPrice !== undefined) {
    where.price = {};
    if (f.minPrice !== undefined) where.price.$gte = f.minPrice;
    if (f.maxPrice !== undefined) where.price.$lte = f.maxPrice;
  }
  if (f.lowStock !== undefined) where.quantity = { $lte: f.lowStock };
  if (f.q) {
    const re = new RegExp(escapeRegex(f.q), 'i');
    where.$or = ['name', 'brand', 'model', 'description', 'category', 'sku'].map((k) => ({ [k]: re }));
  }
  return where;
}

class MongoItemDAO {
  async create(data) {
    const doc = await Item.create(data);
    return this.findById(doc._id);
  }

  async findById(id) {
    return Item.findById(id).lean();
  }

  async findByIds(ids) {
    return Item.find({ _id: { $in: ids } }).lean();
  }

  async findBySku(sku) {
    return Item.findOne({ sku }).lean();
  }

  async search(filters = {}) {
    const { limit, page, skip } = paging(filters);
    const where = buildWhere(filters);
    const sort = SORTS[filters.sort] || SORTS['name-asc'];
    // Case-insensitive ordering so "iPad" sorts with "Inspiron", not after "XPS".
    const query = Item.find(where).sort(sort).collation({ locale: 'en', strength: 2 });
    if (!filters.all) query.skip(skip).limit(limit);
    const [items, total] = await Promise.all([query.lean(), Item.countDocuments(where)]);
    return { items, total, page, pages: Math.max(Math.ceil(total / limit), 1) };
  }

  async distinct(field, filters = {}) {
    const values = await Item.distinct(field, buildWhere(filters));
    return values.filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }

  async update(id, patch) {
    return Item.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after', runValidators: true }).lean();
  }

  /** Removes stock only if enough is left. Returns the updated item, or null. */
  async decrementStock(id, qty) {
    return Item.findOneAndUpdate(
      { _id: id, quantity: { $gte: qty } },
      { $inc: { quantity: -qty, salesCount: qty } },
      { returnDocument: 'after' },
    ).lean();
  }

  /** Puts stock back (used to roll back a partly-applied checkout). */
  async restoreStock(id, qty) {
    return Item.findByIdAndUpdate(id, { $inc: { quantity: qty, salesCount: -qty } }, { returnDocument: 'after' }).lean();
  }

  /** Admin +/- adjustment; refuses to go below zero. Returns the item, or null. */
  async adjustStock(id, change) {
    const where = { _id: id };
    if (change < 0) where.quantity = { $gte: -change };
    return Item.findOneAndUpdate(where, { $inc: { quantity: change } }, { returnDocument: 'after' }).lean();
  }

  async count() {
    return Item.countDocuments();
  }
}

module.exports = MongoItemDAO;
