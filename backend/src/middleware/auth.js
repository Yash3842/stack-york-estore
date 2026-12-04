/** Authentication middleware: reads the Bearer token and loads the user. */
const AppError = require('../utils/AppError');
const { verifyToken } = require('../services/authService');
const DAOFactory = require('../dao/DAOFactory');

async function requireAuth(req, _res, next) {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw AppError.unauthorized();
  const payload = verifyToken(token);
  const user = await DAOFactory.get('user').findById(payload.sub);
  if (!user) throw AppError.unauthorized('Your account no longer exists');
  req.user = user;
  next();
}

function requireAdmin(req, _res, next) {
  if (!req.user || req.user.role !== 'admin') throw AppError.forbidden('Administrators only');
  next();
}

module.exports = { requireAuth, requireAdmin };
