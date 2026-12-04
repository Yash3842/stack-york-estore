/**
 * Shopping cart. The cart is stored per user in the database, so it survives
 * logout/login. Guests keep a cart in the browser, which is merged in on login.
 */
const DAOFactory = require('../dao/DAOFactory');
const AppError = require('../utils/AppError');
const v = require('../utils/validators');
const { round2 } = require('../utils/tax');
const { presentMany } = require('./catalogService');

const carts = () => DAOFactory.get('cart');
const items = () => DAOFactory.get('item');
const MAX_PER_LINE = 99;

/** Joins the stored { itemId, quantity } lines with live product data and totals. */
async function hydrate(userId) {
  const cart = await carts().findByUser(userId);
  const ids = cart.items.map((l) => l.itemId);
  const products = ids.length ? await presentMany(await items().findByIds(ids)) : [];
  const byId = Object.fromEntries(products.map((p) => [p._id, p]));

  const lines = [];
  for (const line of cart.items) {
    const item = byId[line.itemId];
    if (!item) continue; // product was deleted - drop it silently
    lines.push({
      item: {
        _id: item._id, name: item.name, brand: item.brand, category: item.category, price: item.price,
        imageUrl: item.imageUrl, quantity: item.quantity, inStock: item.inStock, lowStock: item.lowStock,
      },
      quantity: line.quantity,
      lineTotal: round2(item.price * line.quantity),
      exceedsStock: line.quantity > item.quantity,
    });
  }
  return {
    items: lines,
    itemCount: lines.reduce((n, l) => n + l.quantity, 0),
    subtotal: round2(lines.reduce((s, l) => s + l.lineTotal, 0)),
    hasStockProblems: lines.some((l) => l.exceedsStock),
  };
}

async function loadProduct(itemId) {
  v.objectId(itemId, 'Product id');
  const item = await items().findById(itemId);
  if (!item) throw AppError.notFound('Product not found');
  return item;
}

function stockError(item, wanted) {
  if (item.quantity <= 0) return AppError.badRequest(`${item.name} is out of stock`);
  return AppError.badRequest(`Only ${item.quantity} left in stock for ${item.name}`, { itemId: item._id, available: item.quantity, requested: wanted });
}

async function addItem(userId, body = {}) {
  const item = await loadProduct(body.itemId);
  const qty = v.int(body.quantity ?? 1, 'Quantity', { min: 1, max: MAX_PER_LINE });
  const cart = await carts().findByUser(userId);
  const lines = cart.items.map((l) => ({ ...l }));
  const existing = lines.find((l) => l.itemId === item._id);
  const newQty = (existing ? existing.quantity : 0) + qty;
  if (newQty > item.quantity) throw stockError(item, newQty);
  if (newQty > MAX_PER_LINE) throw AppError.badRequest(`You can add at most ${MAX_PER_LINE} of one product`);
  if (existing) existing.quantity = newQty; else lines.push({ itemId: item._id, quantity: qty });
  await carts().save(userId, lines);
  return hydrate(userId);
}

async function setQuantity(userId, itemId, body = {}) {
  const qty = v.int(body.quantity, 'Quantity', { min: 0, max: MAX_PER_LINE });
  if (qty === 0) return removeItem(userId, itemId);
  const item = await loadProduct(itemId);
  if (qty > item.quantity) throw stockError(item, qty);
  const cart = await carts().findByUser(userId);
  const lines = cart.items.map((l) => ({ ...l }));
  const existing = lines.find((l) => l.itemId === item._id);
  if (existing) existing.quantity = qty; else lines.push({ itemId: item._id, quantity: qty });
  await carts().save(userId, lines);
  return hydrate(userId);
}

async function removeItem(userId, itemId) {
  v.objectId(itemId, 'Product id');
  const cart = await carts().findByUser(userId);
  await carts().save(userId, cart.items.filter((l) => l.itemId !== itemId));
  return hydrate(userId);
}

async function clear(userId) {
  await carts().save(userId, []);
  return hydrate(userId);
}

/** Merges a guest cart (from localStorage) into the user's saved cart, capped by stock. */
async function merge(userId, body = {}) {
  if (!Array.isArray(body.items)) throw AppError.badRequest('items must be a list');
  if (body.items.length > 100) throw AppError.badRequest('Too many items');
  const cart = await carts().findByUser(userId);
  const lines = cart.items.map((l) => ({ ...l }));
  const skipped = [];
  for (const raw of body.items) {
    const id = typeof raw?.itemId === 'string' ? raw.itemId : '';
    const qty = Number(raw?.quantity);
    if (!/^[a-f0-9]{24}$/i.test(id) || !Number.isInteger(qty) || qty < 1) { skipped.push(id || null); continue; }
    const item = await items().findById(id);
    if (!item || item.quantity <= 0) { skipped.push(id); continue; }
    const existing = lines.find((l) => l.itemId === id);
    const wanted = Math.min((existing ? existing.quantity : 0) + qty, item.quantity, MAX_PER_LINE);
    if (existing) existing.quantity = wanted; else lines.push({ itemId: id, quantity: wanted });
  }
  await carts().save(userId, lines);
  return { cart: await hydrate(userId), skipped };
}

module.exports = { hydrate, addItem, setQuantity, removeItem, clear, merge };
