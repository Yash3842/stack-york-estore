/**
 * Uploaded photos and videos (review media, admin product images).
 * Files are stored in the database (MediaDAO) so they survive restarts of the
 * free cloud host, whose disk is wiped on every deploy.
 */
const DAOFactory = require('../dao/DAOFactory');
const AppError = require('../utils/AppError');
const v = require('../utils/validators');

const media = () => DAOFactory.get('media');

const IMAGE = /^image\/(png|jpe?g|webp|gif)$/;
const VIDEO = /^video\/(mp4|webm|quicktime)$/;
const MAX_IMAGE = 3 * 1024 * 1024;
const MAX_VIDEO = 12 * 1024 * 1024;

const publicUrl = (id) => `/api/media/${id}`;

/** Saves one uploaded file (from multer's memory storage). */
async function save(file, ownerId, { imagesOnly = false } = {}) {
  if (!file) throw AppError.badRequest('Choose a file to upload');
  const isImage = IMAGE.test(file.mimetype);
  const isVideo = !imagesOnly && VIDEO.test(file.mimetype);
  if (!isImage && !isVideo) {
    throw AppError.badRequest(imagesOnly ? 'Only PNG, JPG, WebP or GIF images are allowed' : 'Only photos (PNG, JPG, WebP, GIF) or videos (MP4, WebM, MOV) are allowed');
  }
  if (isImage && file.size > MAX_IMAGE) throw AppError.badRequest('Photos can be at most 3 MB');
  if (isVideo && file.size > MAX_VIDEO) throw AppError.badRequest('Videos can be at most 12 MB');
  const saved = await media().create({ kind: isImage ? 'image' : 'video', mime: file.mimetype, size: file.size, data: file.buffer, ownerId });
  return { id: saved._id, kind: saved.kind, url: publicUrl(saved._id) };
}

async function get(id) {
  v.objectId(id, 'Media id');
  const m = await media().findById(id);
  if (!m) throw AppError.notFound('File not found');
  return m;
}

/** Checks media ids sent with a review: they must exist and belong to the reviewer. */
async function forReview(ids, userId) {
  if (ids === undefined || ids === null) return [];
  if (!Array.isArray(ids)) throw AppError.badRequest('media must be a list of uploaded file ids');
  if (ids.length > 4) throw AppError.badRequest('You can attach at most 4 photos or videos');
  ids.forEach((id) => v.objectId(id, 'Media id'));
  const found = await media().findManyMeta(ids);
  return ids.map((id) => {
    const m = found.find((x) => x._id === id);
    if (!m || m.ownerId !== userId) throw AppError.badRequest('One of the attached files was not found - please upload it again');
    return { id, kind: m.kind, url: publicUrl(id) };
  });
}

module.exports = { save, get, forReview, publicUrl, MAX_VIDEO };
