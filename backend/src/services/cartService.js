/**
 * Shopping cart. The cart is stored per user in the database, so it survives
 * logout/login. Guests keep a cart in the browser, which is merged in on login.
 */
const DAOFactory = require('../dao/DAOFactory');
const AppError = require('../utils/AppError');
const v = require('../utils/validators');
const { round2 } = require('../utils/tax');
const { presentMany } = require('./catalogService');
const opt = require('../utils/options');

const carts = () => DAOFactory.get('cart');
const items = () => DAOFactory.get('item');
const MAX_PER_LINE = 99;

/** The stored options of a line, re-checked against the product (bad old choices fall back to defaults). */
function choiceFor(item, line) {
  try { return opt.resolve(item, line.options); } catch { return opt.resolve(item, {}); }
}

/** Joins the stored { itemId, quantity, options } lines with live product data and totals. */
async function hydrate(userId) {
  const cart = await carts().findByUser(userId);
  const ids = [...new Set(cart.items.map((l) => l.itemId))];
  const products = ids.length ? await presentMany(await items().findByIds(ids)) : [];
  const byId = Object.fromEntries(products.map((p) => [p._id, p]));

  // Stock is shared by all options of a product, so add up every line of the same product.
  const wanted = {};
  for (const l of cart.items) wanted[l.itemId] = (wanted[l.itemId] || 0) + l.quantity;

  const lines = [];
  for (const line of cart.items) {
    const item = byId[line.itemId];
    if (!item) continue; // product was deleted - drop it silently
    const choice = choiceFor(item, line);
    lines.push({
      key: opt.lineKey(item._id, choice.options),
      item: {
        _id: item._id, name: item.name, brand: item.brand, category: item.category, price: item.price,
        imageUrl: item.imageUrl, quantity: item.quantity, inStock: item.inStock, lowStock: item.lowStock,
        options: item.options || [],
      },
      options: choice.options,
      optionText: opt.describe(choice.options),
      imageUrl: choice.imageUrl,
      unitPrice: choice.unitPrice,
      quantity: line.quantity,
      lineTotal: round2(choice.unitPrice * line.quantity),
      exceedsStock: wanted[item._id] > item.quantity,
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

/** Saved lines with their keys, so a line can be found by product + options. */
async function keyedLines(userId) {
  const cart = await carts().findByUser(userId);
  return cart.items.map((l) => ({ itemId: l.itemId, quantity: l.quantity, options: l.options || {}, key: opt.lineKey(l.itemId, l.options || {}) }));
}

const store = (lines) => lines.map(({ itemId, quantity, options }) => ({ itemId, quantity, options }));
const totalFor = (lines, itemId) => lines.filter((l) => l.itemId === itemId).reduce((n, l) => n + l.quantity, 0);

async function addItem(userId, body = {}) {
  const item = await loadProduct(body.itemId);
  const qty = v.int(body.quantity ?? 1, 'Quantity', { min: 1, max: MAX_PER_LINE });
  const { options } = opt.resolve(item, body.options);
  const key = opt.lineKey(item._id, options);
  const lines = await keyedLines(userId);
  const existing = lines.find((l) => l.key === key);
  const newQty = (existing ? existing.quantity : 0) + qty;
  if (newQty > MAX_PER_LINE) throw AppError.badRequest(`You can add at most ${MAX_PER_LINE} of one product`);
  const total = totalFor(lines, item._id) + qty;
  if (total > item.quantity) throw stockError(item, total);
  if (existing) existing.quantity = newQty; else lines.push({ itemId: item._id, quantity: qty, options, key });
  await carts().save(userId, store(lines));
  return hydrate(userId);
}

/** key is a cart line key ("<itemId>|Colour=Black") or a plain item id. */
async function setQuantity(userId, key, body = {}) {
  const qty = v.int(body.quantity, 'Quantity', { min: 0, max: MAX_PER_LINE });
  if (qty === 0) return removeItem(userId, key);
  const { itemId, options: raw } = opt.parseKey(key);
  const item = await loadProduct(itemId);
  if (body.options !== undefined && Object.keys(raw).length) return changeOptions(userId, item, key, qty, body.options);
  const { options } = opt.resolve(item, Object.keys(raw).length ? raw : body.options);
  const lineK = opt.lineKey(item._id, options);
  const lines = await keyedLines(userId);
  const existing = lines.find((l) => l.key === lineK) || (!Object.keys(raw).length && lines.find((l) => l.itemId === item._id));
  const total = totalFor(lines, item._id) - (existing ? existing.quantity : 0) + qty;
  if (total > item.quantity) throw stockError(item, total);
  if (existing) existing.quantity = qty; else lines.push({ itemId: item._id, quantity: qty, options, key: lineK });
  await carts().save(userId, store(lines));
  return hydrate(userId);
}

/** Edit in the cart: move a line to other options (e.g. Black -> Silver, 256 GB -> 512 GB). */
async function changeOptions(userId, item, key, qty, rawOptions) {
  const { options } = opt.resolve(item, rawOptions);
  const target = opt.lineKey(item._id, options);
  let lines = await keyedLines(userId);
  const line = lines.find((l) => l.key === key);
  if (!line) throw AppError.notFound('That item is no longer in your cart');
  const others = totalFor(lines, item._id) - line.quantity;
  if (others + qty > item.quantity) throw stockError(item, others + qty);
  const existing = target !== key && lines.find((l) => l.key === target);
  if (existing) {
    existing.quantity = Math.min(existing.quantity + qty, MAX_PER_LINE);
    lines = lines.filter((l) => l.key !== key);
  } else {
    Object.assign(line, { options, key: target, quantity: qty });
  }
  await carts().save(userId, store(lines));
  return hydrate(userId);
}

async function removeItem(userId, key) {
  const { itemId, options } = opt.parseKey(key);
  v.objectId(itemId, 'Product id');
  const lines = await keyedLines(userId);
  // A plain item id removes every line of that product; a full key removes just that line.
  const keep = Object.keys(options).length
    ? lines.filter((l) => l.key !== key)
    : lines.filter((l) => l.itemId !== itemId);
  await carts().save(userId, store(keep));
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
  const lines = await keyedLines(userId);
  const skipped = [];
  for (const raw of body.items) {
    const id = typeof raw?.itemId === 'string' ? raw.itemId : '';
    const qty = Number(raw?.quantity);
    if (!/^[a-f0-9]{24}$/i.test(id) || !Number.isInteger(qty) || qty < 1) { skipped.push(id || null); continue; }
    const item = await items().findById(id);
    if (!item || item.quantity <= 0) { skipped.push(id); continue; }
    let options;
    try { ({ options } = opt.resolve(item, raw.options)); } catch { skipped.push(id); continue; }
    const key = opt.lineKey(id, options);
    const existing = lines.find((l) => l.key === key);
    const room = item.quantity - totalFor(lines, id);
    const add = Math.min(qty, room, MAX_PER_LINE - (existing ? existing.quantity : 0));
    if (add <= 0) { skipped.push(id); continue; }
    if (existing) existing.quantity += add; else lines.push({ itemId: id, quantity: add, options, key });
  }
  await carts().save(userId, store(lines));
  return { cart: await hydrate(userId), skipped };
}

module.exports = { hydrate, addItem, setQuantity, removeItem, clear, merge };
