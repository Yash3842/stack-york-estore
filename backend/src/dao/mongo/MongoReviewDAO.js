/** ReviewDAO backed by MongoDB. */
const { Review } = require('../../models');

class MongoReviewDAO {
  async create(data) {
    const doc = await Review.create(data);
    return Review.findById(doc._id).lean();
  }

  async findByItem(itemId) {
    return Review.find({ itemId }).sort({ createdAt: -1 }).lean();
  }

  async findByUserAndItem(userId, itemId) {
    return Review.findOne({ userId, itemId }).lean();
  }

  /** Returns { [itemId]: { average, count } } for the given items. */
  async stats(itemIds) {
    const rows = await Review.aggregate([
      { $match: { itemId: { $in: itemIds } } },
      { $group: { _id: '$itemId', average: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]);
    return Object.fromEntries(rows.map((r) => [r._id, { average: Math.round(r.average * 10) / 10, count: r.count }]));
  }
}

module.exports = MongoReviewDAO;
