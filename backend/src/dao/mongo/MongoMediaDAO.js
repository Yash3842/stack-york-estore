/** MediaDAO backed by MongoDB - uploaded photos/videos are kept in the database so they survive restarts. */
const { Media } = require('../../models');

class MongoMediaDAO {
  async create(data) {
    const doc = await Media.create(data);
    return { _id: doc._id, kind: doc.kind, mime: doc.mime, size: doc.size, ownerId: doc.ownerId };
  }

  /** Full record including the bytes. */
  async findById(id) {
    return Media.findById(id).lean();
  }

  /** Metadata only (no bytes), for checking ownership. */
  async findManyMeta(ids) {
    return Media.find({ _id: { $in: ids } }).select('-data').lean();
  }
}

module.exports = MongoMediaDAO;
