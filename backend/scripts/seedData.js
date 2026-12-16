/**
 * Loads sample data through the DAOs, so it works with either data store.
 * The product catalogue is always loaded. The sample accounts below (with their
 * orders and reviews) are only created for the automated tests (config.demoUsers);
 * a real deployment has no shared demo logins - its only admin is ADMIN_EMAIL.
 */
const bcrypt = require('bcryptjs');
const config = require('../src/config');
const DAOFactory = require('../src/dao/DAOFactory');
const { orderNumber } = require('../src/utils/ids');
const { taxRateFor, round2 } = require('../src/utils/tax');
const products = require('./products');

const addr = (fullName, street, city, province, postalCode, phone) => ({ fullName, street, city, province, postalCode, phone, country: 'Canada' });

const PEOPLE = [
  {
    email: 'admin@estore.test', password: 'Admin@4413', firstName: 'Store', lastName: 'Admin', role: 'admin',
    shippingAddress: addr('Store Admin', '4700 Keele St', 'Toronto', 'ON', 'M3J 1P3', '416-736-2100'),
  },
  {
    email: 'alice@example.com', password: 'Customer@4413', firstName: 'Alice', lastName: 'Martin', role: 'customer',
    shippingAddress: addr('Alice Martin', '567 Yonge St', 'Toronto', 'ON', 'M4Y 1Z2', '647-123-4567'),
    card: { cardholderName: 'Alice Martin', brand: 'Visa', last4: '4242', expiryMonth: 12, expiryYear: 2029 },
  },
  {
    email: 'bob@example.com', password: 'Customer@4413', firstName: 'Bob', lastName: 'Tremblay', role: 'customer',
    shippingAddress: addr('Bob Tremblay', '945 Rue Sainte-Catherine', 'Montreal', 'QC', 'H3B 1E2', '514-123-8569'),
    card: { cardholderName: 'Bob Tremblay', brand: 'Mastercard', last4: '4444', expiryMonth: 6, expiryYear: 2028 },
  },
  {
    email: 'carol@example.com', password: 'Customer@4413', firstName: 'Carol', lastName: 'Singh', role: 'customer',
    shippingAddress: addr('Carol Singh', '189 Keele St', 'Toronto', 'ON', 'M6P 2K1', '416-123-9568'),
  },
];

const daysAgo = (n) => new Date(Date.now() - n * 86400000);

async function seed() {
  const userDAO = DAOFactory.get('user');
  const itemDAO = DAOFactory.get('item');
  const orderDAO = DAOFactory.get('order');
  const reviewDAO = DAOFactory.get('review');
  const logDAO = DAOFactory.get('inventoryLog');

  const users = [];
  for (const { password, ...person } of (config.demoUsers ? PEOPLE : [])) {
    const passwordHash = await bcrypt.hash(password, 10);
    users.push(await userDAO.create({ ...person, phone: person.shippingAddress.phone, emailVerified: true, wishlist: [], billingAddress: person.shippingAddress, passwordHash }));
  }

  const items = [];
  for (const product of products) {
    const item = await itemDAO.create(product);
    items.push(item);
    await logDAO.create({ itemId: item._id, itemName: item.name, change: item.quantity, quantityAfter: item.quantity, reason: 'created', by: 'seed' });
  }
  const bySku = Object.fromEntries(items.map((i) => [i.sku, i]));
  if (!config.demoUsers) return { users: 0, items: items.length, orders: 0, reviews: 0 };

  // [customer index, days ago, [[sku, qty], ...]]
  const history = [
    [1, 26, [['LAP-001', 1], ['ACC-001', 1]]],
    [2, 21, [['PHN-003', 1]]],
    [1, 17, [['AUD-001', 2]]],
    [3, 12, [['TAB-002', 1], ['ACC-003', 2]]],
    [2, 8, [['AUD-002', 1], ['WEA-002', 1]]],
    [3, 4, [['PHN-004', 1]]],
    [1, 1, [['TAB-001', 1], ['AUD-005', 1]]],
  ];
  let orders = 0;
  const sold = {};
  for (const [ui, ago, lines] of history) {
    const user = users[ui];
    const orderLines = lines.map(([sku, quantity]) => {
      const it = bySku[sku];
      return { itemId: it._id, name: it.name, brand: it.brand, category: it.category, imageUrl: it.imageUrl, price: it.price, quantity, lineTotal: round2(it.price * quantity) };
    });
    const subtotal = round2(orderLines.reduce((s, l) => s + l.lineTotal, 0));
    const shippingCost = subtotal >= 100 ? 0 : 9.99;
    const taxRate = taxRateFor(user.shippingAddress.province);
    const tax = round2((subtotal + shippingCost) * taxRate);
    const created = daysAgo(ago);
    await orderDAO.create({
      orderNumber: orderNumber(created), userId: user._id, customer: { name: `${user.firstName} ${user.lastName}`, email: user.email },
      items: orderLines, subtotal, shippingCost, taxRate, tax, total: round2(subtotal + shippingCost + tax),
      shippingAddress: user.shippingAddress, billingAddress: user.shippingAddress,
      payment: { brand: user.card?.brand || 'Visa', last4: user.card?.last4 || '1111', authorizationId: `AUTH-SEED${orders}` },
      status: 'paid', createdAt: created,
    });
    for (const l of orderLines) {
      sold[l.itemId] = (sold[l.itemId] || 0) + l.quantity;
      // Best selling = units sold before the store opened (baseSales) + sales here.
      const base = products.find((p) => p.sku === Object.keys(bySku).find((k) => bySku[k]._id === l.itemId))?.baseSales || 0;
      await itemDAO.update(l.itemId, { salesCount: base + sold[l.itemId] });
    }
    orders += 1;
  }

  const reviews = [
    [1, 'LAP-001', 5, 'Silent, fast and the battery really does last all day. Perfect for lectures.'],
    [2, 'LAP-001', 4, 'Great laptop. Wish the base model had more storage.'],
    [1, 'AUD-001', 5, 'Noise cancelling on the subway is unreal.'],
    [2, 'PHN-003', 4, 'Camera is incredible, phone is huge though.'],
    [3, 'TAB-002', 5, 'Bought it for note-taking, works great with the pencil.'],
    [2, 'AUD-002', 5, 'Most comfortable headphones I have owned.'],
    [3, 'PHN-004', 4, 'Excellent value for the price.'],
  ];
  for (const [ui, sku, rating, comment] of reviews) {
    const u = users[ui];
    await reviewDAO.create({ itemId: bySku[sku]._id, userId: u._id, userName: `${u.firstName} ${u.lastName.charAt(0)}.`, rating, comment });
  }

  return { users: users.length, items: items.length, orders, reviews: reviews.length };
}

/**
 * Brings existing sample products up to date with products.js:
 *  - adds options (colour, storage ...) to products that have none yet;
 *  - switches products that still show sample pictures to the current sample
 *    photos (real photos where we have them). Images an admin uploaded are kept.
 */
const syncReport = { ranAt: null, updated: 0, added: 0, errors: [] };

async function syncCatalogExtras() {
  syncReport.ranAt = new Date().toISOString();
  syncReport.errors = [];
  const itemDAO = DAOFactory.get('item');
  const { items } = await itemDAO.search({ all: true });
  const bySku = Object.fromEntries(products.map((p) => [p.sku, p]));
  // Sample pictures: our illustrations, earlier Wikimedia photos, or any host the sample photos use.
  // Anything else (an admin upload) is left alone.
  const sampleHosts = new Set(products.flatMap((p) => p.images || []).filter((u) => /^https:/.test(u)).map((u) => new URL(u).hostname));
  const isSample = (url) => !url || url.startsWith('/img/products/') || url.includes('wikimedia.org/')
    || (/^https:/.test(url) && sampleHosts.has(new URL(url).hostname));
  let updated = 0;
  for (const item of items) {
    const sample = bySku[item.sku];
    if (!sample) continue;
    try {
    const patch = {};
    const hasOptions = Array.isArray(item.options) && item.options.length;
    if (!hasOptions) {
      patch.options = sample.options;
      if (item.specs && sample.specs) patch.specs = sample.specs;
    }
    if (isSample(item.imageUrl) && item.imageUrl !== sample.imageUrl) {
      patch.imageUrl = sample.imageUrl;
      patch.images = sample.images;
      if (hasOptions) {
        // Same choices, but point colours at the new photos and put the pictured colour first.
        patch.options = item.options.map((g) => {
          const fresh = sample.options.find((x) => x.name === g.name);
          if (!fresh) return g;
          const values = g.values.map((v) => {
            const f = fresh.values.find((x) => x.label === v.label);
            const out = { ...v };
            delete out.imageUrl;
            if (f?.imageUrl) out.imageUrl = f.imageUrl;
            else if (v.imageUrl && !isSample(v.imageUrl)) out.imageUrl = v.imageUrl;
            return out;
          });
          const order = fresh.values.map((x) => x.label);
          values.sort((a, b) => (order.indexOf(a.label) + 1 || 99) - (order.indexOf(b.label) + 1 || 99));
          return { name: g.name, values };
        });
      }
    } else if (!hasOptions) {
      patch.images = sample.images;
    }
    if (!item.releaseDate && sample.releaseDate) patch.releaseDate = sample.releaseDate;
    if (sample.descriptionFr && !item.descriptionFr) patch.descriptionFr = sample.descriptionFr;
    if ((item.salesCount || 0) < sample.baseSales) patch.salesCount = sample.baseSales + (item.salesCount || 0);
    if (Object.keys(patch).length) {
      await itemDAO.update(item._id, patch);
      updated += 1;
    }
    } catch (err) {
      // One bad product must not stop the rest, or the server from starting.
      syncReport.errors.push({ sku: item.sku, step: 'update', message: err.message });
      console.error(`[seed] could not update ${item.sku}: ${err.message}`);
    }
  }
  // Sample products added to products.js after the database was first seeded.
  const have = new Set(items.map((i) => i.sku));
  const logDAO = DAOFactory.get('inventoryLog');
  let added = 0;
  for (const product of products) {
    if (have.has(product.sku)) continue;
    try {
      const item = await itemDAO.create(product);
      await logDAO.create({ itemId: item._id, itemName: item.name, change: item.quantity, quantityAfter: item.quantity, reason: 'created', by: 'catalog update' });
      added += 1;
    } catch (err) {
      syncReport.errors.push({ sku: product.sku, step: 'add', message: err.message });
      console.error(`[seed] could not add ${product.sku}: ${err.message}`);
    }
  }
  syncReport.updated = updated;
  syncReport.added = added;
  return updated + added;
}

/**
 * Accounts: removes the old shared demo logins (and the test accounts made while checking
 * the live site) together with their orders, carts and reviews, and makes ADMIN_EMAIL the
 * only administrator. Runs at start-up on MongoDB; does nothing while demo users are on.
 */
async function enforceAccounts() {
  if (DAOFactory.store !== 'mongo' || config.demoUsers) return { removed: 0, admins: 0 };
  const { User, Order, Cart, Review } = require('../src/models');
  const demoEmails = PEOPLE.map((p) => p.email);
  const stale = await User.find({ $or: [{ email: { $in: demoEmails } }, { email: /\+(stacktest|audit)\d+@/ }] }, { _id: 1 }).lean();
  const ids = stale.map((u) => u._id);
  const idStrings = ids.map(String); // orders, carts and reviews store the user id as a string
  if (ids.length) {
    await Order.deleteMany({ userId: { $in: idStrings } });
    await Cart.deleteMany({ userId: { $in: idStrings } });
    await Review.deleteMany({ userId: { $in: idStrings } });
    await User.deleteMany({ _id: { $in: ids } });
  }
  const filter = config.adminEmail ? { role: 'admin', email: { $ne: config.adminEmail } } : { role: 'admin' };
  await User.updateMany(filter, { $set: { role: 'customer' } });
  let admins = 0;
  if (config.adminEmail) admins = (await User.updateOne({ email: config.adminEmail }, { $set: { role: 'admin' } })).matchedCount;
  return { removed: ids.length, admins };
}

module.exports = { seed, syncCatalogExtras, syncReport, enforceAccounts, PEOPLE };
