/** Identity management: registration, login and tokens. */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const DAOFactory = require('../dao/DAOFactory');
const AppError = require('../utils/AppError');
const v = require('../utils/validators');
const googleAuth = require('./googleAuth');

const users = () => DAOFactory.get('user');

/** Only ADMIN_EMAIL gets the admin role; everyone who signs up is a customer. */
const roleFor = (email) => (config.adminEmail && String(email).toLowerCase() === config.adminEmail ? 'admin' : 'customer');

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
function profileParts(body, { partial = false, requireCvv = true } = {}) {
  const out = {};
  if (!partial || body.firstName !== undefined) out.firstName = v.str(body.firstName, 'First name', { max: 50 });
  if (!partial || body.lastName !== undefined) out.lastName = v.str(body.lastName, 'Last name', { max: 50 });
  if (body.phone !== undefined && body.phone !== '') out.phone = v.phoneNumber(body.phone, 'Phone');
  if (body.shippingAddress) out.shippingAddress = v.address(body.shippingAddress, 'Shipping address');
  if (body.billingAddress) out.billingAddress = v.address(body.billingAddress, 'Billing address');
  // The CVV is checked here and then discarded - card rules forbid storing it.
  if (body.card) out.card = v.maskCard(v.card(body.card, { requireCvv }));
  if (body.language !== undefined) {
    if (!['en', 'fr'].includes(body.language)) throw AppError.badRequest('language must be en or fr');
    out.language = body.language;
  }
  return out;
}

async function register(body = {}) {
  const email = v.email(body.email);
  const password = v.password(body.password);
  const profile = profileParts(body);
  if (profile.shippingAddress && !profile.billingAddress) profile.billingAddress = profile.shippingAddress;

  if (await users().findByEmail(email)) throw AppError.conflict('An account with this email already exists');
  const passwordHash = await bcrypt.hash(password, 10);
  if (!profile.phone) throw AppError.badRequest('Phone is required');
  let user;
  try {
    user = await users().create({ email, passwordHash, role: roleFor(email), emailVerified: false, wishlist: [], ...profile });
  } catch (err) {
    if (err.code === 11000) throw AppError.conflict('An account with this email already exists');
    throw err;
  }
  // Send the verification code; a mail problem must never stop the account being created.
  let verification = { sent: false };
  try {
    verification = await require('./accountService').sendVerification(user._id);
  } catch (err) {
    console.error('[mail] verification email failed:', err.message);
  }
  return { token: issueToken(user), user, verification };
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

/**
 * Sign in or sign up with a Google account. The browser sends the ID token that
 * Google Identity Services returned; we verify it, then find the user by email
 * (linking the Google id) or create a new customer account.
 */
async function loginWithGoogle(body = {}) {
  if (!config.googleClientId) throw new AppError(503, 'Google sign-in is not set up on this server');
  const credential = v.str(body.credential, 'Google credential', { max: 5000 });
  const payload = await googleAuth.verify(credential);
  if (!payload?.email || payload.email_verified === false) {
    throw AppError.unauthorized('Your Google account email is not verified');
  }
  const email = payload.email.toLowerCase();
  let user = await users().findByEmail(email);
  let created = false;
  if (user) {
    // Google has verified this email, so the account counts as verified too.
    if (!user.googleId || !user.emailVerified) user = await users().update(user._id, { googleId: payload.sub, emailVerified: true });
  } else {
    // No password is ever used for this account; store a random hash so the field is never empty.
    const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
    const firstName = (payload.given_name || payload.name || email.split('@')[0]).slice(0, 50);
    const lastName = (payload.family_name || '-').slice(0, 50);
    user = await users().create({ email, passwordHash, firstName, lastName, role: roleFor(email), googleId: payload.sub, emailVerified: true, wishlist: [], language: body.language === 'fr' ? 'fr' : 'en' });
    created = true;
  }
  return { token: issueToken(user), user, created };
}

module.exports = { register, login, loginWithGoogle, issueToken, verifyToken, profileParts };
