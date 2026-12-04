/** UserDAO backed by MongoDB. Returns plain objects; never leaks the password hash unless asked. */
const { User } = require('../../models');
const { escapeRegex, paging } = require('../queryHelpers');

const PUBLIC = '-passwordHash -codes';

class MongoUserDAO {
  async create(data) {
    const doc = await User.create(data);
    return this.findById(doc._id);
  }

  async findById(id, { withSecrets = false } = {}) {
    const q = User.findById(id);
    if (!withSecrets) q.select(PUBLIC);
    return q.lean();
  }

  async findByEmail(email, { withPassword = false } = {}) {
    const q = User.findOne({ email: email.toLowerCase() });
    if (!withPassword) q.select(PUBLIC);
    return q.lean();
  }

  async update(id, patch) {
    return User.findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after', runValidators: true }).select(PUBLIC).lean();
  }

  async list(filters = {}) {
    const { limit, page, skip } = paging(filters);
    const where = {};
    if (filters.q) {
      const re = new RegExp(escapeRegex(filters.q), 'i');
      where.$or = [{ email: re }, { firstName: re }, { lastName: re }];
    }
    if (filters.role) where.role = filters.role;
    const [users, total] = await Promise.all([
      User.find(where).select(PUBLIC).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      User.countDocuments(where),
    ]);
    return { users, total, page, pages: Math.max(Math.ceil(total / limit), 1) };
  }

  async count() {
    return User.countDocuments();
  }
}

module.exports = MongoUserDAO;
