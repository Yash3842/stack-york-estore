/** OrderDAO backed by MongoDB. Also powers the admin sales history and filters. */
const { Order } = require('../../models');
const { paging, dateRange } = require('../queryHelpers');

function buildWhere(f = {}) {
  const where = {};
  if (f.userId) where.userId = f.userId;
  if (f.itemId) where['items.itemId'] = f.itemId;
  if (f.status) where.status = Array.isArray(f.status) ? { $in: f.status } : f.status;
  if (f.returnRequested) where['returnRequest.status'] = 'requested';
  const range = dateRange(f.from, f.to);
  if (range) where.createdAt = range;
  return where;
}

class MongoOrderDAO {
  async create(data) {
    const doc = await Order.create(data);
    return this.findById(doc._id);
  }

  async findById(id) {
    return Order.findById(id).lean();
  }

  async update(id, patch) {
    return Order.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after' }).lean();
  }

  async findByUser(userId, { status = 'paid' } = {}) {
    return Order.find({ userId, status: Array.isArray(status) ? { $in: status } : status }).sort({ createdAt: -1 }).lean();
  }

  async search(filters = {}) {
    const { limit, page, skip } = paging(filters);
    const where = buildWhere(filters);
    const query = Order.find(where).sort({ createdAt: -1 });
    if (!filters.all) query.skip(skip).limit(limit);
    const [orders, total] = await Promise.all([query.lean(), Order.countDocuments(where)]);
    return { orders, total, page, pages: Math.max(Math.ceil(total / limit), 1) };
  }
}

module.exports = MongoOrderDAO;
