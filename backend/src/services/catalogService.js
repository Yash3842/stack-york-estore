/** Catalog: browsing, filtering, searching, sorting, product details and reviews. */
const config = require('../config');
const DAOFactory = require('../dao/DAOFactory');
const AppError = require('../utils/AppError');
const v = require('../utils/validators');
const { SORTS } = require('../dao/queryHelpers');

const items = () => DAOFactory.get('item');
const reviews = () => DAOFactory.get('review');

/** Adds the fields every view needs: stock flags and rating. */
function present(item, stats = {}) {
  if (!item) return item;
  const s = stats[item._id] || { average: 0, count: 0 };
  return {
    ...item,
    specs: item.specs || {},
    inStock: item.quantity > 0,
    lowStock: item.quantity > 0 && item.quantity <= config.lowStockThreshold,
    rating: s.average,
    reviewCount: s.count,
  };
}

async function presentMany(list) {
  const stats = list.length ? await reviews().stats(list.map((i) => i._id)) : {};
  return list.map((i) => present(i, stats));
}

/** Turns raw query-string values into a validated filter object. */
function parseFilters(q = {}) {
  const f = {};
  const one = (x) => (Array.isArray(x) ? x[0] : x);
  if (one(q.category)) f.category = v.str(one(q.category), 'category', { max: 60 });
  if (q.brand) {
    const brands = (Array.isArray(q.brand) ? q.brand : String(q.brand).split(',')).map((b) => b.trim()).filter(Boolean);
    if (brands.length) f.brand = brands.length === 1 ? brands[0] : brands;
  }
  if (one(q.model)) f.model = v.str(one(q.model), 'model', { max: 60 });
  if (one(q.q)) f.q = v.str(one(q.q), 'Search', { max: 100 });
  if (one(q.minPrice) !== undefined && one(q.minPrice) !== '') f.minPrice = v.money(one(q.minPrice), 'minPrice');
  if (one(q.maxPrice) !== undefined && one(q.maxPrice) !== '') f.maxPrice = v.money(one(q.maxPrice), 'maxPrice');
  if (f.minPrice !== undefined && f.maxPrice !== undefined && f.minPrice > f.maxPrice) {
    throw AppError.badRequest('minPrice cannot be greater than maxPrice');
  }
  if (one(q.inStock) === 'true') f.inStock = true;
  if (one(q.featured) === 'true') f.featured = true;
  const sort = one(q.sort);
  if (sort) {
    if (!SORTS[sort]) throw AppError.badRequest(`sort must be one of: ${Object.keys(SORTS).join(', ')}`);
    f.sort = sort;
  }
  if (one(q.page)) f.page = v.int(one(q.page), 'page', { min: 1, max: 10000 });
  if (one(q.limit)) f.limit = v.int(one(q.limit), 'limit', { min: 1, max: 100 });
  return f;
}

async function list(query) {
  const filters = parseFilters(query);
  if (filters.sort === 'rating') {
    // Ratings live in the reviews collection, so sort the full match set here.
    const all = await items().search({ ...filters, all: true });
    const enriched = (await presentMany(all.items)).sort((a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount || a.name.localeCompare(b.name));
    const limit = filters.limit || 24;
    const page = filters.page || 1;
    return { items: enriched.slice((page - 1) * limit, page * limit), total: all.total, page, pages: Math.max(Math.ceil(all.total / limit), 1) };
  }
  const result = await items().search(filters);
  return { ...result, items: await presentMany(result.items) };
}

async function categories() {
  const all = await items().search({ all: true });
  const counts = {};
  for (const i of all.items) counts[i.category] = (counts[i.category] || 0) + 1;
  return Object.entries(counts).map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
}

async function brands(query = {}) {
  const f = {};
  if (query.category) f.category = v.str(String(query.category), 'category', { max: 60 });
  return items().distinct('brand', f);
}

async function models(query = {}) {
  const f = {};
  if (query.category) f.category = v.str(String(query.category), 'category', { max: 60 });
  if (query.brand) {
    const b = String(query.brand).split(',').map((x) => x.trim()).filter(Boolean);
    if (b.length) f.brand = b.length === 1 ? b[0] : b;
  }
  return items().distinct('model', f);
}

async function getItem(id) {
  v.objectId(id, 'Product id');
  const item = await items().findById(id);
  if (!item) throw AppError.notFound('Product not found');
  const [presented] = await presentMany([item]);
  return presented;
}

async function listReviews(itemId) {
  await getItem(itemId);
  const list = await reviews().findByItem(itemId);
  const count = list.length;
  const average = count ? Math.round((list.reduce((s, r) => s + r.rating, 0) / count) * 10) / 10 : 0;
  return { reviews: list, average, count };
}

async function addReview(itemId, user, body = {}) {
  await getItem(itemId);
  const rating = v.int(body.rating, 'Rating', { min: 1, max: 5 });
  const comment = v.str(body.comment, 'Comment', { required: false, max: 1000 }) || '';
  if (await reviews().findByUserAndItem(user._id, itemId)) throw AppError.conflict('You have already reviewed this product');
  const media = await require('./mediaService').forReview(body.media, user._id);
  try {
    return await reviews().create({ itemId, userId: user._id, userName: `${user.firstName} ${user.lastName.charAt(0)}.`, rating, comment, media });
  } catch (err) {
    if (err.code === 11000) throw AppError.conflict('You have already reviewed this product');
    throw err;
  }
}

module.exports = { list, categories, brands, models, getItem, listReviews, addReview, present, presentMany, parseFilters };
