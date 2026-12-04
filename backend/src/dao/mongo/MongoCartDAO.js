/** CartDAO backed by MongoDB - one cart document per user, so the cart survives logout. */
const { Cart } = require('../../models');

class MongoCartDAO {
  async findByUser(userId) {
    const cart = await Cart.findOne({ userId }).lean();
    return cart || { userId, items: [] };
  }

  async save(userId, items) {
    return Cart.findOneAndUpdate(
      { userId },
      { $set: { items } },
      { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true },
    ).lean();
  }
}

module.exports = MongoCartDAO;
