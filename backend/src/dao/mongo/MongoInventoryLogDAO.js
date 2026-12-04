/** InventoryLogDAO backed by MongoDB - the inventory history shown to admins. */
const { InventoryLog } = require('../../models');
const { paging } = require('../queryHelpers');

class MongoInventoryLogDAO {
  async create(data) {
    const doc = await InventoryLog.create(data);
    return InventoryLog.findById(doc._id).lean();
  }

  async list(filters = {}) {
    const { limit, page, skip } = paging(filters);
    const where = {};
    if (filters.itemId) where.itemId = filters.itemId;
    if (filters.reason) where.reason = filters.reason;
    const [entries, total] = await Promise.all([
      InventoryLog.find(where).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      InventoryLog.countDocuments(where),
    ]);
    return { entries, total, page, pages: Math.max(Math.ceil(total / limit), 1) };
  }
}

module.exports = MongoInventoryLogDAO;
