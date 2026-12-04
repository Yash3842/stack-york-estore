/** Identity management: registration, login and tokens. */
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const DAOFactory = require('../dao/DAOFactory');
const AppError = require('../utils/AppError');
const v = require('../utils/validators');

const users = () => DAOFactory.get('user');

function issueToken(user) {
  return jwt.sign({ sub: user._id, role: user.role }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

function verifyToken(token) {
  try {
    return jwt.verify(token, config.jwtSecret);
  } catch {
    throw AppError.unauthorized('Your session has expired. Please log in again.');
  }
}

/** Validates the optional profile parts shared by register and profile update. */
function profileParts(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.firstName !== undefined) out.firstName = v.str(body.firstName, 'First name', { max: 50 });
  if (!partial || body.lastName !== undefined) out.lastName = v.str(body.lastName, 'Last name', { max: 50 });
  if (body.shippingAddress) out.shippingAddress = v.address(body.shippingAddress, 'Shipping address');
  if (body.billingAddress) out.billingAddress = v.address(body.billingAddress, 'Billing address');
  if (body.card) out.card = v.maskCard(v.card(body.card));
  return out;
}

async function register(body = {}) {
  const email = v.email(body.email);
  const password = v.password(body.password);
  const profile = profileParts(body);
  if (profile.shippingAddress && !profile.billingAddress) profile.billingAddress = profile.shippingAddress;

  if (await users().findByEmail(email)) throw AppError.conflict('An account with this email already exists');
  const passwordHash = await bcrypt.hash(password, 10);
  let user;
  try {
    user = await users().create({ email, passwordHash, role: 'customer', ...profile });
  } catch (err) {
    if (err.code === 11000) throw AppError.conflict('An account with this email already exists');
    throw err;
  }
  return { token: issueToken(user), user };
}

async function login(body = {}) {
  const email = v.email(body.email);
  if (typeof body.password !== 'string' || !body.password) throw AppError.badRequest('Password is required');
  const found = await users().findByEmail(email, { withPassword: true });
  // Same message either way, so the API does not reveal which emails exist.
  if (!found || !(await bcrypt.compare(body.password, found.passwordHash))) {
    throw AppError.unauthorized('Incorrect email or password');
  }
  const user = await users().findById(found._id);
  return { token: issueToken(user), user };
}

module.exports = { register, login, issueToken, verifyToken, profileParts };
