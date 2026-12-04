/** Wishlist (bonus): saved products kept on the account, so they survive logout. */
const DAOFactory = require('../dao/DAOFactory');
const AppError = require('../utils/AppError');
const v = require('../utils/validators');
const { presentMany } = require('./catalogService');

const users = () => DAOFactory.get('user');
const items = () => DAOFactory.get('item');
const MAX = 100;

async function get(userId) {
  const user = await users().findById(userId);
  const ids = user?.wishlist || [];
  if (!ids.length) return [];
  const found = await items().findByIds(ids);
  const byId = Object.fromEntries(found.map((i) => [i._id, i]));
  return presentMany(ids.map((id) => byId[id]).filter(Boolean));
}

async function add(userId, itemId) {
  v.objectId(itemId, 'Product id');
  if (!(await items().findById(itemId))) throw AppError.notFound('Product not found');
  const user = await users().findById(userId);
  const list = user.wishlist || [];
  if (!list.includes(itemId)) {
    if (list.length >= MAX) throw AppError.badRequest(`Your wishlist can hold at most ${MAX} products`);
    await users().update(userId, { wishlist: [itemId, ...list] });
  }
  return get(userId);
}

async function remove(userId, itemId) {
  v.objectId(itemId, 'Product id');
  const user = await users().findById(userId);
  await users().update(userId, { wishlist: (user.wishlist || []).filter((id) => id !== itemId) });
  return get(userId);
}

module.exports = { get, add, remove };
