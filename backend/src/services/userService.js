/** Customer profile: view and update own details, purchase history. */
const DAOFactory = require('../dao/DAOFactory');
const AppError = require('../utils/AppError');
const v = require('../utils/validators');
const { profileParts } = require('./authService');

const users = () => DAOFactory.get('user');

async function getById(id) {
  const user = await users().findById(id);
  if (!user) throw AppError.notFound('User not found');
  return user;
}

async function updateProfile(id, body = {}) {
  if (!v.isPlainObject(body)) throw AppError.badRequest('Request body must be an object');
  const patch = profileParts(body, { partial: true });
  if (body.removeCard === true) patch.card = null;
  if (!Object.keys(patch).length) throw AppError.badRequest('Nothing to update');
  const user = await users().update(id, patch);
  if (!user) throw AppError.notFound('User not found');
  return user;
}

async function purchaseHistory(userId) {
  const { withLifecycle } = require('./orderService');
  const list = await DAOFactory.get('order').findByUser(userId, { status: ['paid', 'cancelled', 'refunded'] });
  return list.map(withLifecycle);
}

module.exports = { getById, updateProfile, purchaseHistory };
