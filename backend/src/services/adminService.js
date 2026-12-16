/** Administrator use cases: sales history, inventory and customer accounts. */
const DAOFactory = require('../dao/DAOFactory');
const AppError = require('../utils/AppError');
const v = require('../utils/validators');
const { round2 } = require('../utils/tax');
const { presentMany, parseFilters } = require('./catalogService');
const { InventorySubject, LowStockObserver } = require('../events/InventorySubject');
const { profileParts } = require('./authService');

const orders = () => DAOFactory.get('order');
const items = () => DAOFactory.get('item');
const users = () => DAOFactory.get('user');
const logs = () => DAOFactory.get('inventoryLog');

/* ---------------- Sales ---------------- */

function salesFilters(q = {}) {
  const f = {};
  if (q.customerId) f.userId = v.objectId(String(q.customerId), 'customerId');
  if (q.itemId) f.itemId = v.objectId(String(q.itemId), 'itemId');
  f.from = v.date(q.from, 'from');
  f.to = v.date(q.to, 'to');
  if (f.from && f.to && f.from > f.to) throw AppError.badRequest('"from" date must be before "to" date');
  const status = q.status ?? 'paid';
  const STATUSES = ['paid', 'payment_failed', 'cancelled', 'refunded', 'return_requested', 'all'];
  if (!STATUSES.includes(status)) throw AppError.badRequest(`status must be one of: ${STATUSES.join(', ')}`);
  if (status === 'return_requested') f.returnRequested = true;
  else if (status !== 'all') f.status = status;
  if (q.page) f.page = v.int(q.page, 'page', { min: 1 });
  if (q.limit) f.limit = v.int(q.limit, 'limit', { min: 1, max: 100 });
  return f;
}

async function sales(query) {
  const { withLifecycle } = require('./orderService');
  const res = await orders().search(salesFilters(query));
  return { ...res, orders: res.orders.map(withLifecycle) };
}

async function salesSummary(query = {}) {
  const f = salesFilters({ ...query, status: 'paid' });
  const { orders: list } = await orders().search({ ...f, all: true });
  const byCategory = {};
  const products = {};
  const byDay = {};
  let revenue = 0;
  let units = 0;
  for (const o of list) {
    revenue += o.subtotal;
    const day = new Date(o.createdAt).toISOString().slice(0, 10);
    byDay[day] = round2((byDay[day] || 0) + o.subtotal);
    for (const l of o.items) {
      units += l.quantity;
      byCategory[l.category] = round2((byCategory[l.category] || 0) + l.lineTotal);
      products[l.itemId] ??= { itemId: l.itemId, name: l.name, units: 0, revenue: 0 };
      products[l.itemId].units += l.quantity;
      products[l.itemId].revenue = round2(products[l.itemId].revenue + l.lineTotal);
    }
  }
  return {
    orders: list.length,
    units,
    revenue: round2(revenue),
    averageOrder: list.length ? round2(revenue / list.length) : 0,
    byCategory: Object.entries(byCategory).map(([category, total]) => ({ category, revenue: total })).sort((a, b) => b.revenue - a.revenue),
    byDay: Object.entries(byDay).map(([date, total]) => ({ date, revenue: total })).sort((a, b) => a.date.localeCompare(b.date)),
    topProducts: Object.values(products).sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    lowStock: LowStockObserver.alerts,
  };
}

async function getSale(orderId) {
  v.objectId(orderId, 'Order id');
  const order = await orders().findById(orderId);
  if (!order) throw AppError.notFound('Order not found');
  return require('./orderService').withLifecycle(order);
}

/* ---------------- Inventory ---------------- */

function itemFields(body, { partial = false } = {}) {
  if (!v.isPlainObject(body)) throw AppError.badRequest('Request body must be an object');
  const out = {};
  const want = (k) => !partial || body[k] !== undefined;
  if (want('name')) out.name = v.str(body.name, 'Name', { max: 120 });
  if (want('description')) out.description = v.str(body.description, 'Description', { max: 2000 });
  if (body.descriptionFr !== undefined) out.descriptionFr = v.str(body.descriptionFr, 'Description (French)', { required: false, max: 2000 }) || '';
  if (want('category')) out.category = v.str(body.category, 'Category', { max: 60 });
  if (want('brand')) out.brand = v.str(body.brand, 'Brand', { max: 60 });
  if (body.model !== undefined) out.model = v.str(body.model, 'Model', { required: false, max: 60 }) || '';
  if (want('price')) {
    out.price = v.money(body.price, 'Price');
    if (out.price <= 0) throw AppError.badRequest('Price must be greater than 0');
  }
  if (!partial) out.quantity = v.int(body.quantity ?? 0, 'Quantity', { min: 0, max: 100000 });
  if (body.imageUrl !== undefined) out.imageUrl = v.str(body.imageUrl, 'Image URL', { required: false, max: 500 }) || '';
  if (body.featured !== undefined) out.featured = body.featured === true || body.featured === 'true';
  if (body.specs !== undefined) {
    if (!v.isPlainObject(body.specs)) throw AppError.badRequest('specs must be an object of name/value pairs');
    // MongoDB map keys cannot contain "." or start with "$".
    out.specs = Object.fromEntries(Object.entries(body.specs).slice(0, 20)
      .map(([k, val]) => [String(k).replace(/[.$]/g, ' ').trim().slice(0, 40), String(val).slice(0, 120)])
      .filter(([k]) => k));
  }
  if (body.releaseDate !== undefined && body.releaseDate !== '') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.releaseDate)) || Number.isNaN(Date.parse(body.releaseDate))) throw AppError.badRequest('Release date must look like 2026-09-18');
    out.releaseDate = String(body.releaseDate);
  }
  if (body.images !== undefined) out.images = imageList(body.images);
  if (body.options !== undefined) out.options = optionGroups(body.options);
  return out;
}

const IMAGE_RE = /^(\/[\w./-]+|https:\/\/[^\s"'<>]+)$/;

function imageList(list) {
  if (!Array.isArray(list)) throw AppError.badRequest('images must be a list of image URLs');
  if (list.length > 12) throw AppError.badRequest('At most 12 images per product');
  return list.map((u, i) => {
    const url = v.str(u, `Image ${i + 1}`, { max: 500 });
    if (!IMAGE_RE.test(url)) throw AppError.badRequest(`Image ${i + 1} must be an uploaded image or an https:// link`);
    return url;
  });
}

/** [{ name: 'Colour', values: [{ label, hex?, priceDelta?, imageUrl? }] }] - see utils/options.js. */
function optionGroups(groups) {
  if (!Array.isArray(groups)) throw AppError.badRequest('options must be a list of option groups');
  if (groups.length > 4) throw AppError.badRequest('At most 4 option groups (e.g. Colour, Storage)');
  const names = new Set();
  return groups.map((g, gi) => {
    if (!v.isPlainObject(g)) throw AppError.badRequest(`Option group ${gi + 1} must be an object`);
    const name = v.str(g.name, `Option group ${gi + 1}: name`, { max: 30 }).replace(/[|=.$]/g, ' ').trim();
    if (names.has(name)) throw AppError.badRequest(`Option "${name}" is listed twice`);
    names.add(name);
    if (!Array.isArray(g.values) || !g.values.length) throw AppError.badRequest(`Option "${name}" needs at least one value`);
    if (g.values.length > 12) throw AppError.badRequest(`Option "${name}" can have at most 12 values`);
    const labels = new Set();
    const values = g.values.map((val, vi) => {
      const raw = v.isPlainObject(val) ? val : { label: val };
      const label = v.str(raw.label, `${name} value ${vi + 1}`, { max: 40 }).replace(/[|=]/g, ' ').trim();
      if (labels.has(label)) throw AppError.badRequest(`${name} "${label}" is listed twice`);
      labels.add(label);
      const out = { label };
      if (raw.hex) {
        if (!/^#[0-9a-f]{6}$/i.test(String(raw.hex))) throw AppError.badRequest(`${name} "${label}": colour must look like #1d1d1f`);
        out.hex = String(raw.hex).toLowerCase();
      }
      if (raw.priceDelta !== undefined && raw.priceDelta !== '' && raw.priceDelta !== null) {
        const d = Number(raw.priceDelta);
        if (!Number.isFinite(d) || d < 0 || d > 10000) throw AppError.badRequest(`${name} "${label}": extra price must be between 0 and 10000`);
        if (d) out.priceDelta = Math.round(d * 100) / 100;
      }
      if (raw.imageUrl) {
        const url = String(raw.imageUrl);
        if (!IMAGE_RE.test(url)) throw AppError.badRequest(`${name} "${label}": image must be an uploaded image or an https:// link`);
        out.imageUrl = url;
      }
      return out;
    });
    return { name, values };
  });
}

async function listItems(query) {
  const f = parseFilters(query);
  if (query.lowStock === 'true') f.lowStock = 3;
  const result = await items().search(f);
  return { ...result, items: await presentMany(result.items) };
}

async function createItem(body, admin) {
  const fields = itemFields(body);
  const sku = v.str(body.sku, 'SKU', { required: false, max: 30 })
    || `${fields.category.slice(0, 3)}-${Date.now().toString(36)}`.toUpperCase();
  if (await items().findBySku(sku)) throw AppError.conflict('A product with this SKU already exists');
  const item = await items().create({ releaseDate: new Date().toISOString().slice(0, 10), ...fields, sku, imageUrl: fields.imageUrl || '/img/products/placeholder.svg' });
  await InventorySubject.notify({ item, change: item.quantity, reason: 'created', by: admin?.email });
  const [presented] = await presentMany([item]);
  return presented;
}

async function updateItem(id, body, admin) {
  v.objectId(id, 'Product id');
  const before = await items().findById(id);
  if (!before) throw AppError.notFound('Product not found');
  const patch = itemFields(body, { partial: true });
  if (body.quantity !== undefined) patch.quantity = v.int(body.quantity, 'Quantity', { min: 0, max: 100000 });
  if (!Object.keys(patch).length) throw AppError.badRequest('Nothing to update');
  const item = await items().update(id, patch);
  if (patch.quantity !== undefined && patch.quantity !== before.quantity) {
    const change = patch.quantity - before.quantity;
    await InventorySubject.notify({ item, change, reason: change > 0 ? 'restock' : 'adjustment', by: admin?.email, note: 'Quantity set directly' });
  }
  const [presented] = await presentMany([item]);
  return presented;
}

async function adjustStock(id, body = {}, admin) {
  v.objectId(id, 'Product id');
  const change = v.int(body.change, 'Change', { min: -100000, max: 100000 });
  if (change === 0) throw AppError.badRequest('Change cannot be 0');
  const note = v.str(body.note, 'Note', { required: false, max: 200 });
  const existing = await items().findById(id);
  if (!existing) throw AppError.notFound('Product not found');
  const item = await items().adjustStock(id, change);
  if (!item) throw AppError.badRequest(`Cannot remove ${-change}: only ${existing.quantity} in stock`);
  await InventorySubject.notify({ item, change, reason: change > 0 ? 'restock' : 'adjustment', by: admin?.email, note });
  const [presented] = await presentMany([item]);
  return presented;
}

async function inventoryHistory(query = {}) {
  const f = {};
  if (query.itemId) f.itemId = v.objectId(String(query.itemId), 'itemId');
  if (query.reason) f.reason = String(query.reason);
  if (query.page) f.page = v.int(query.page, 'page', { min: 1 });
  if (query.limit) f.limit = v.int(query.limit, 'limit', { min: 1, max: 100 });
  return logs().list(f);
}

/* ---------------- Customer accounts ---------------- */

async function listUsers(query = {}) {
  const f = {};
  if (query.q) f.q = v.str(String(query.q), 'Search', { max: 100 });
  if (query.role) f.role = String(query.role);
  if (query.page) f.page = v.int(query.page, 'page', { min: 1 });
  if (query.limit) f.limit = v.int(query.limit, 'limit', { min: 1, max: 100 });
  return users().list(f);
}

async function getUser(id) {
  v.objectId(id, 'User id');
  const user = await users().findById(id);
  if (!user) throw AppError.notFound('User not found');
  const history = (await orders().findByUser(id, { status: ['paid', 'cancelled', 'refunded'] })).map(require('./orderService').withLifecycle);
  return { user, orders: history };
}

async function updateUser(id, body = {}) {
  v.objectId(id, 'User id');
  if (!v.isPlainObject(body)) throw AppError.badRequest('Request body must be an object');
  const patch = profileParts(body, { partial: true, requireCvv: false });
  if (body.role !== undefined) {
    if (!['customer', 'admin'].includes(body.role)) throw AppError.badRequest('role must be customer or admin');
    patch.role = body.role;
  }
  if (body.removeCard === true) patch.card = null;
  if (!Object.keys(patch).length) throw AppError.badRequest('Nothing to update');
  const user = await users().update(id, patch);
  if (!user) throw AppError.notFound('User not found');
  return user;
}

module.exports = {
  sales, salesSummary, getSale, listItems, createItem, updateItem, adjustStock, inventoryHistory, listUsers, getUser, updateUser,
};
