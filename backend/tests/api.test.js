/**
 * End-to-end API tests: every required use case plus bad-input cases.
 *
 *   npm test          -> in-memory DAOs, no database needed
 *   npm run test:mongo -> the same tests against a real MongoDB
 *                        (TEST_MONGODB_URI, default mongodb://localhost:27017/estore_test)
 *                        The test database is wiped first - never point it at real data.
 */
const USE_MONGO = !!process.env.TEST_MONGODB_URI;
process.env.DATA_STORE = USE_MONGO ? 'mongo' : 'memory';
process.env.PAYMENT_MODE = 'local';
process.env.NODE_ENV = 'test';

const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../src/app');
const { seed } = require('../scripts/seedData');
const DAOFactory = require('../src/dao/DAOFactory');
const { PaymentGatewayFactory } = require('../src/services/payment/PaymentGatewayFactory');

const app = createApp();
const api = () => request(app);
const ADDRESS = { fullName: 'Test User', street: '1 Test St', city: 'Toronto', province: 'ON', postalCode: 'M3J1P3', phone: '416-555-0100' };
const CARD = { cardholderName: 'Test User', number: '4242 4242 4242 4242', expiryMonth: 12, expiryYear: new Date().getFullYear() + 2, cvv: '123' };

let admin; let alice; let items;
const auth = (t) => ({ Authorization: `Bearer ${t}` });

async function login(email, password) {
  const res = await api().post('/api/auth/login').send({ email, password });
  assert.equal(res.status, 200, res.body.message);
  return res.body.token;
}

async function newCustomer(extra = {}) {
  const email = `u${Date.now()}${Math.random().toString(16).slice(2, 6)}@test.ca`;
  const res = await api().post('/api/auth/register').send({ email, password: 'Passw0rd!', firstName: 'Test', lastName: 'User', phone: '(416) 555-0100', shippingAddress: ADDRESS, ...extra });
  assert.equal(res.status, 201, res.body.message);
  return res.body;
}

before(async () => {
  if (USE_MONGO) {
    const mongoose = require('mongoose');
    const Database = require('../src/config/db');
    if (!/test/i.test(process.env.TEST_MONGODB_URI)) throw new Error('TEST_MONGODB_URI must name a test database (contain "test") - it is wiped');
    await Database.getInstance().connect(process.env.TEST_MONGODB_URI);
    await mongoose.connection.dropDatabase();
    await mongoose.connection.syncIndexes();
    DAOFactory.use('mongo');
  } else {
    DAOFactory.use('memory');
  }
  await seed();
  admin = await login('admin@estore.test', 'Admin@4413');
  alice = await login('alice@example.com', 'Customer@4413');
  items = (await api().get('/api/items?limit=100')).body.items;
});

after(async () => {
  if (USE_MONGO) await require('../src/config/db').getInstance().disconnect();
});

describe('identity', () => {
  test('register returns a token and never the password hash or full card', async () => {
    const { token, user } = await newCustomer({ card: CARD });
    assert.ok(token);
    assert.equal(user.passwordHash, undefined);
    assert.equal(user.card.last4, '4242');
    assert.equal(user.card.number, undefined);
    assert.equal(user.shippingAddress.postalCode, 'M3J 1P3');
    assert.equal(user.shippingAddress.phone, '416-555-0100');
  });

  test('register rejects bad input with clear messages', async () => {
    const cases = [
      [{ email: 'nope', password: 'Passw0rd!', firstName: 'a', lastName: 'b' }, /valid email/],
      [{ email: 'x@y.ca', password: 'short', firstName: 'a', lastName: 'b' }, /8 characters/],
      [{ email: 'x@y.ca', password: 'Passw0rd!', lastName: 'b' }, /First name is required/],
      [{ email: 'x@y.ca', password: 'Passw0rd!', firstName: 'a', lastName: 'b', shippingAddress: { ...ADDRESS, province: 'XX' } }, /province/],
      [{ email: 'x@y.ca', password: 'Passw0rd!', firstName: 'a', lastName: 'b', card: { ...CARD, number: '4242424242424241' } }, /Card number/],
      [{ email: 'x@y.ca', password: 'Passw0rd!', firstName: 'a', lastName: 'b', card: { ...CARD, cvv: undefined } }, /CVV/],
      [{ email: 'x@y.ca', password: 'Passw0rd!', firstName: 'a', lastName: 'b', phone: '555-0100' }, /10-digit/],
      [{ email: 'x@y.ca', password: 'Passw0rd!', firstName: 'a', lastName: 'b' }, /Phone is required/],
      [{ email: 'x@y.ca', password: 'Passw0rd!', firstName: 'a', lastName: 'b', phone: '4165550100', shippingAddress: { ...ADDRESS, phone: '12345' } }, /10-digit/],
    ];
    for (const [body, re] of cases) {
      const res = await api().post('/api/auth/register').send(body);
      assert.equal(res.status, 400);
      assert.equal(res.body.status, 'error');
      assert.match(res.body.message, re);
    }
  });

  test('duplicate email -> 409; wrong password -> 401; garbage JSON -> 400', async () => {
    const dup = await api().post('/api/auth/register').send({ email: 'alice@example.com', password: 'Passw0rd!', firstName: 'a', lastName: 'b' });
    assert.equal(dup.status, 409);
    const bad = await api().post('/api/auth/login').send({ email: 'alice@example.com', password: 'wrong-pass1' });
    assert.equal(bad.status, 401);
    const junk = await api().post('/api/auth/login').set('Content-Type', 'application/json').send('{bad json');
    assert.equal(junk.status, 400);
  });

  test('protected routes need a valid token', async () => {
    assert.equal((await api().get('/api/users/me')).status, 401);
    assert.equal((await api().get('/api/users/me').set(auth('not.a.token'))).status, 401);
  });
});

describe('google sign-in', () => {
  const googleAuth = require('../src/services/googleAuth');
  const config = require('../src/config');

  test('is hidden until a Client ID is configured', async () => {
    const old = config.googleClientId;
    config.googleClientId = '';
    assert.equal((await api().get('/api/config')).body.googleClientId, null);
    assert.equal((await api().post('/api/auth/google').send({ credential: 'x' })).status, 503);
    config.googleClientId = old;
  });

  test('creates a new account, then signs the same person in again', async () => {
    const old = config.googleClientId;
    config.googleClientId = 'test-client.apps.googleusercontent.com';
    const email = `g${Date.now()}@gmail.com`;
    googleAuth.setVerifier(async (tok) => {
      if (tok !== 'good-token') throw require('../src/utils/AppError').unauthorized('bad token');
      return { sub: 'google-123', email, email_verified: true, given_name: 'Gina', family_name: 'Lee' };
    });
    const first = await api().post('/api/auth/google').send({ credential: 'good-token' });
    assert.equal(first.status, 200);
    assert.equal(first.body.created, true);
    assert.equal(first.body.user.firstName, 'Gina');
    const again = await api().post('/api/auth/google').send({ credential: 'good-token' });
    assert.equal(again.body.created, false);
    assert.equal(again.body.user._id, first.body.user._id);
    assert.equal((await api().get('/api/users/me').set(auth(again.body.token))).body.user.email, email);
    assert.equal((await api().post('/api/auth/google').send({ credential: 'forged' })).status, 401);
    assert.equal((await api().post('/api/auth/google').send({})).status, 400);
    googleAuth.setVerifier(null);
    config.googleClientId = old;
  });

  test('links Google to an existing email account', async () => {
    const old = config.googleClientId;
    config.googleClientId = 'test-client.apps.googleusercontent.com';
    googleAuth.setVerifier(async () => ({ sub: 'google-alice', email: 'alice@example.com', email_verified: true, given_name: 'Alice' }));
    const res = await api().post('/api/auth/google').send({ credential: 'any' });
    assert.equal(res.body.created, false);
    assert.equal(res.body.user.lastName, 'Martin');
    googleAuth.setVerifier(null);
    config.googleClientId = old;
  });
});

describe('email codes, password reset and wishlist', () => {
  const { MailerFactory, ConsoleMailer } = require('../src/services/mail/MailerFactory');
  const lastCode = (outbox) => outbox[0].text.match(/(\d{6})/)[1];

  test('registration emails a 6-digit code; verifying it marks the email verified', async () => {
    const mailer = new ConsoleMailer();
    MailerFactory.set(mailer);
    const { token, user, verification } = await newCustomer();
    assert.equal(user.emailVerified, false);
    assert.equal(user.phone, '416-555-0100');
    assert.equal(user.codes, undefined);
    assert.equal(verification.sent, true);
    assert.match(mailer.outbox[0].subject, /verification code/);
    const code = lastCode(mailer.outbox);
    assert.equal(verification.demoCode, code);
    const wrong = await api().post('/api/auth/verify-email').set(auth(token)).send({ code: code === '000000' ? '111111' : '000000' });
    assert.equal(wrong.status, 400);
    assert.equal((await api().post('/api/auth/verify-email').set(auth(token)).send({ code: 'abc' })).status, 400);
    const ok = await api().post('/api/auth/verify-email').set(auth(token)).send({ code });
    assert.equal(ok.body.user.emailVerified, true);
    assert.equal((await api().post('/api/auth/verify-email/send').set(auth(token))).body.alreadyVerified, true);
  });

  test('resending a code too quickly is refused', async () => {
    MailerFactory.set(new ConsoleMailer());
    const { token } = await newCustomer();
    assert.equal((await api().post('/api/auth/verify-email/send').set(auth(token))).status, 429);
  });

  test('forgot password: same answer for unknown emails, code resets the password', async () => {
    const mailer = new ConsoleMailer();
    MailerFactory.set(mailer);
    const unknown = await api().post('/api/auth/forgot-password').send({ email: 'nobody@nowhere.ca' });
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.demoCode, undefined);
    const email = `reset${Date.now()}@test.ca`;
    await api().post('/api/auth/register').send({ email, password: 'OldPassw0rd', firstName: 'R', lastName: 'S', phone: '6475550199' });
    await new Promise((r) => setTimeout(r, 10));
    // the registration code was just sent; the reset code is a different purpose so it is allowed
    const sent = await api().post('/api/auth/forgot-password').send({ email });
    assert.equal(sent.body.message, unknown.body.message);
    const code = sent.body.demoCode;
    assert.match(code, /^\d{6}$/);
    const bad = await api().post('/api/auth/reset-password').send({ email, code: '999999' === code ? '999998' : '999999', password: 'NewPassw0rd' });
    assert.equal(bad.status, 400);
    const good = await api().post('/api/auth/reset-password').send({ email, code, password: 'NewPassw0rd' });
    assert.equal(good.status, 200);
    assert.equal((await api().post('/api/auth/login').send({ email, password: 'OldPassw0rd' })).status, 401);
    assert.equal((await api().post('/api/auth/login').send({ email, password: 'NewPassw0rd' })).status, 200);
    assert.equal((await api().post('/api/auth/reset-password').send({ email, code, password: 'Another1x' })).status, 400);
  });

  test('checkout sends an order confirmation email', async () => {
    const mailer = new ConsoleMailer();
    MailerFactory.set(mailer);
    PaymentGatewayFactory.set(PaymentGatewayFactory.create('local'));
    const { token } = await newCustomer({ card: CARD });
    await api().post('/api/cart/items').set(auth(token)).send({ itemId: items[1]._id, quantity: 1 });
    const res = await api().post('/api/orders/checkout').set(auth(token)).send({ useSavedShipping: true, useSavedCard: true, card: { cvv: '123' } });
    assert.equal(res.status, 201);
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(mailer.outbox.some((m) => m.subject.includes(res.body.order.orderNumber)));
  });

  test('wishlist: add, list, remove; kept on the account', async () => {
    const { token } = await newCustomer();
    assert.deepEqual((await api().get('/api/wishlist').set(auth(token))).body.items, []);
    await api().post(`/api/wishlist/${items[0]._id}`).set(auth(token));
    const two = await api().post(`/api/wishlist/${items[3]._id}`).set(auth(token));
    assert.equal(two.body.items.length, 2);
    assert.equal(two.body.items[0]._id, items[3]._id);
    await api().post(`/api/wishlist/${items[3]._id}`).set(auth(token)); // no duplicates
    assert.equal((await api().get('/api/users/me').set(auth(token))).body.user.wishlist.length, 2);
    const left = await api().delete(`/api/wishlist/${items[0]._id}`).set(auth(token));
    assert.equal(left.body.items.length, 1);
    assert.equal((await api().post('/api/wishlist/aaaaaaaaaaaaaaaaaaaaaaaa').set(auth(token))).status, 404);
    assert.equal((await api().get('/api/wishlist')).status, 401);
  });
});

describe('profile', () => {
  test('customer can view and update profile and card', async () => {
    const { token } = await newCustomer();
    const res = await api().put('/api/users/me').set(auth(token)).send({ firstName: 'Changed', card: CARD });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.firstName, 'Changed');
    assert.equal(res.body.user.card.brand, 'Visa');
    const me = await api().get('/api/users/me').set(auth(token));
    assert.equal(me.body.user.firstName, 'Changed');
  });

  test('empty update is rejected', async () => {
    const res = await api().put('/api/users/me').set(auth(alice)).send({});
    assert.equal(res.status, 400);
  });
});

describe('catalog', () => {
  test('lists items with images and stock flags, with or without login', async () => {
    const res = await api().get('/api/items');
    assert.equal(res.status, 200);
    assert.equal(res.body.total, require('../scripts/products').length);
    const i = res.body.items[0];
    for (const k of ['imageUrl', 'quantity', 'inStock', 'lowStock', 'rating']) assert.ok(k in i, k);
  });

  test('filters by category and brand, searches by keyword', async () => {
    const phones = await api().get('/api/items?category=Phones&limit=100');
    assert.ok(phones.body.items.every((i) => i.category === 'Phones'));
    const brands = await api().get('/api/items?brand=Sony,Bose&limit=100');
    assert.ok(brands.body.items.length >= 4);
    assert.ok(brands.body.items.every((i) => ['Sony', 'Bose'].includes(i.brand)));
    const search = await api().get('/api/items?q=noise');
    assert.ok(search.body.items.some((i) => /noise/i.test(i.description)));
  });

  test('sorts by price both ways and by name', async () => {
    const asc = (await api().get('/api/items?sort=price-asc&limit=100')).body.items.map((i) => i.price);
    assert.deepEqual(asc, [...asc].sort((a, b) => a - b));
    const desc = (await api().get('/api/items?sort=price-desc&limit=100')).body.items.map((i) => i.price);
    assert.deepEqual(desc, [...desc].sort((a, b) => b - a));
    const names = (await api().get('/api/items?sort=name-asc&limit=100')).body.items.map((i) => i.name);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));
  });

  test('newest sorts by release date; best selling by units sold; some items are sold out', async () => {
    const newest = (await api().get('/api/items?sort=newest&limit=5')).body.items;
    const dates = newest.map((i) => new Date(i.releaseDate).getTime());
    assert.deepEqual([...dates].sort((a, b) => b - a), dates);
    assert.match(newest[0].releaseDate, /^2026/);
    const popular = (await api().get('/api/items?sort=popular&limit=10')).body.items;
    for (let k = 1; k < popular.length; k += 1) assert.ok(popular[k - 1].salesCount >= popular[k].salesCount);
    assert.equal(popular[0].name, 'AirPods Pro 2');
    const all = (await api().get('/api/items?limit=100')).body.items;
    assert.ok(all.filter((i) => !i.inStock).length >= 3);
  });

  test('rejects bad query values', async () => {
    assert.equal((await api().get('/api/items?sort=random')).status, 400);
    assert.equal((await api().get('/api/items?minPrice=500&maxPrice=100')).status, 400);
    assert.equal((await api().get('/api/items?page=-1')).status, 400);
    assert.equal((await api().get('/api/items/not-an-id')).status, 400);
    assert.equal((await api().get('/api/items/aaaaaaaaaaaaaaaaaaaaaaaa')).status, 404);
  });

  test('product details include stock remaining; categories and brands list', async () => {
    const res = await api().get(`/api/items/${items[0]._id}`);
    assert.equal(res.body.item.quantity, items[0].quantity);
    assert.equal((await api().get('/api/items/categories')).body.categories.length, 6);
    assert.ok((await api().get('/api/items/brands?category=Audio')).body.brands.includes('Sony'));
    const models = (await api().get('/api/items/models?brand=Apple')).body.models;
    assert.ok(models.includes('Air M4'));
    const byModel = await api().get('/api/items?model=Air%20M4');
    assert.ok(byModel.body.items.every((i) => i.model.startsWith('Air M4')));
  });

  test('reviews can include photos and videos, stored in the database', async () => {
    const { token } = await newCustomer();
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
    let res = await api().post('/api/media').set(auth(token)).attach('file', png, { filename: 'a.png', contentType: 'image/png' });
    assert.equal(res.status, 201, res.body.message);
    const photo = res.body.media;
    assert.equal(photo.kind, 'image');
    res = await api().post('/api/media').set(auth(token)).attach('file', Buffer.alloc(2000, 1), { filename: 'v.mp4', contentType: 'video/mp4' });
    const video = res.body.media;
    assert.equal(video.kind, 'video');
    res = await api().post('/api/media').set(auth(token)).attach('file', Buffer.from('hi'), { filename: 'x.txt', contentType: 'text/plain' });
    assert.equal(res.status, 400);
    // served back, with byte ranges for video
    res = await api().get(photo.url);
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'image/png');
    res = await api().get(video.url).set('Range', 'bytes=0-99');
    assert.equal(res.status, 206);
    assert.equal(res.headers['content-range'], 'bytes 0-99/2000');
    // attach to a review
    const item = items[5];
    res = await api().post(`/api/items/${item._id}/reviews`).set(auth(token)).send({ rating: 5, comment: 'Looks great', media: [photo.id, video.id] });
    assert.equal(res.status, 201, res.body.message);
    assert.deepEqual(res.body.review.media.map((m) => m.kind), ['image', 'video']);
    // someone else's file is refused
    const other = await newCustomer();
    res = await api().post(`/api/items/${item._id}/reviews`).set(auth(other.token)).send({ rating: 4, media: [photo.id] });
    assert.equal(res.status, 400);
  });

  test('reviews: post once, rating 1-5 only', async () => {
    const { token } = await newCustomer();
    const id = items[5]._id;
    assert.equal((await api().post(`/api/items/${id}/reviews`).set(auth(token)).send({ rating: 9 })).status, 400);
    assert.equal((await api().post(`/api/items/${id}/reviews`).set(auth(token)).send({ rating: 4, comment: 'Good' })).status, 201);
    assert.equal((await api().post(`/api/items/${id}/reviews`).set(auth(token)).send({ rating: 5 })).status, 409);
    const list = await api().get(`/api/items/${id}/reviews`);
    assert.ok(list.body.count >= 1);
  });
});

describe('cart', () => {
  test('add, change quantity, remove; totals update', async () => {
    const { token } = await newCustomer();
    const item = items.find((i) => i.quantity >= 5);
    let res = await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: 2 });
    assert.equal(res.body.cart.subtotal, Math.round(item.price * 2 * 100) / 100);
    res = await api().put(`/api/cart/items/${item._id}`).set(auth(token)).send({ quantity: 3 });
    assert.equal(res.body.cart.itemCount, 3);
    res = await api().delete(`/api/cart/items/${item._id}`).set(auth(token));
    assert.equal(res.body.cart.itemCount, 0);
  });

  test('cannot add more than the stock left', async () => {
    const { token } = await newCustomer();
    const item = items.find((i) => i.quantity > 0 && i.quantity <= 3);
    const res = await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: item.quantity + 1 });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /left in stock/);
    const bad = await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: 'two' });
    assert.equal(bad.status, 400);
  });

  test('cart is kept across logout/login and guest cart merges in', async () => {
    const email = `keep${Date.now()}@test.ca`;
    await api().post('/api/auth/register').send({ email, password: 'Passw0rd!', firstName: 'K', lastName: 'P', phone: '4165550100' });
    let token = await login(email, 'Passw0rd!');
    await api().post('/api/cart/items').set(auth(token)).send({ itemId: items[0]._id, quantity: 1 });
    await api().post('/api/auth/logout').set(auth(token));
    token = await login(email, 'Passw0rd!');
    const merged = await api().post('/api/cart/merge').set(auth(token)).send({ items: [{ itemId: items[1]._id, quantity: 1 }, { itemId: 'junk', quantity: 1 }] });
    assert.equal(merged.body.cart.items.length, 2);
    assert.deepEqual(merged.body.skipped, ['junk']);
  });
});

describe('product options (colour, storage, size)', () => {
  const phone = () => items.find((i) => i.options?.some((g) => g.name === 'Storage') && i.quantity >= 4);

  test('items list their option groups and gallery photos', async () => {
    const item = phone();
    assert.ok(item.options.find((g) => g.name === 'Colour').values.every((v) => v.hex));
    assert.ok(Array.isArray(item.images) && item.images.length >= 1);
  });

  test('storage changes the price; each colour/storage is its own cart line; stock is shared', async () => {
    const { token } = await newCustomer();
    const item = phone();
    const colours = item.options.find((g) => g.name === 'Colour').values;
    const storage = item.options.find((g) => g.name === 'Storage').values;
    const bigger = storage[1];
    let res = await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: 1, options: { Colour: colours[1].label, Storage: bigger.label } });
    assert.equal(res.status, 200, res.body.message);
    let line = res.body.cart.items[0];
    assert.equal(line.unitPrice, Math.round((item.price + bigger.priceDelta) * 100) / 100);
    assert.equal(line.options.Colour, colours[1].label);
    assert.equal(line.imageUrl, colours[1].imageUrl || item.imageUrl);
    // Same product, default options -> a second line at the base price
    res = await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: 1 });
    assert.equal(res.body.cart.items.length, 2);
    assert.equal(res.body.cart.items[1].unitPrice, item.price);
    // Change and remove one line by its key
    line = res.body.cart.items[0];
    res = await api().put(`/api/cart/items/${encodeURIComponent(line.key)}`).set(auth(token)).send({ quantity: 2 });
    assert.equal(res.body.cart.itemCount, 3);
    // Stock is shared across options
    const tooMany = await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: item.quantity - 2, options: { Colour: colours[0].label } });
    assert.equal(tooMany.status, 400);
    assert.match(tooMany.body.message, /left in stock/);
    res = await api().delete(`/api/cart/items/${encodeURIComponent(line.key)}`).set(auth(token));
    assert.equal(res.body.cart.items.length, 1);
  });

  test('a cart line can be edited to other options, merging with an identical line', async () => {
    const { token } = await newCustomer();
    const item = phone();
    const [c1, c2] = item.options.find((g) => g.name === 'Colour').values;
    let res = await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: 1, options: { Colour: c1.label } });
    const key = res.body.cart.items[0].key;
    res = await api().put(`/api/cart/items/${encodeURIComponent(key)}`).set(auth(token)).send({ quantity: 2, options: { Colour: c2.label } });
    assert.equal(res.status, 200, res.body.message);
    assert.equal(res.body.cart.items.length, 1);
    assert.equal(res.body.cart.items[0].options.Colour, c2.label);
    assert.equal(res.body.cart.items[0].quantity, 2);
    await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: 1, options: { Colour: c1.label } });
    const lines = (await api().get('/api/cart').set(auth(token))).body.cart.items;
    const first = lines.find((l) => l.options.Colour === c1.label);
    res = await api().put(`/api/cart/items/${encodeURIComponent(first.key)}`).set(auth(token)).send({ quantity: 1, options: { Colour: c2.label } });
    assert.equal(res.body.cart.items.length, 1);
    assert.equal(res.body.cart.items[0].quantity, 3);
  });

  test('unknown options are rejected', async () => {
    const { token } = await newCustomer();
    const item = phone();
    let res = await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, options: { Colour: 'Neon Plaid' } });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /not an available colour/);
    res = await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, options: { Flavour: 'Mint' } });
    assert.equal(res.status, 400);
    res = await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, options: 'red' });
    assert.equal(res.status, 400);
  });

  test('the order keeps the chosen options and their price', async () => {
    const { token } = await newCustomer();
    const item = phone();
    const storage = item.options.find((g) => g.name === 'Storage').values.at(-1);
    await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: 1, options: { Storage: storage.label } });
    let res = await api().post('/api/orders/checkout').set(auth(token)).send({ shippingAddress: ADDRESS, card: CARD });
    if (res.status === 402) res = await api().post('/api/orders/checkout').set(auth(token)).send({ shippingAddress: ADDRESS, card: CARD });
    assert.equal(res.status, 201, res.body.message);
    const ordered = res.body.order.items[0];
    assert.equal(ordered.options.Storage, storage.label);
    assert.equal(ordered.price, Math.round((item.price + storage.priceDelta) * 100) / 100);
  });

  test('guest cart lines with options merge in on login', async () => {
    const { token } = await newCustomer();
    const item = phone();
    const colour = item.options.find((g) => g.name === 'Colour').values[2];
    const res = await api().post('/api/cart/merge').set(auth(token)).send({ items: [{ itemId: item._id, quantity: 1, options: { Colour: colour.label } }, { itemId: item._id, quantity: 1, options: { Colour: 'Nope' } }] });
    assert.equal(res.body.cart.items.length, 1);
    assert.equal(res.body.cart.items[0].options.Colour, colour.label);
    assert.equal(res.body.skipped.length, 1);
  });

  test('admin can set options and extra photos on a product', async () => {
    const item = items.find((i) => i.category === 'Accessories');
    let res = await api().put(`/api/admin/items/${item._id}`).set(auth(admin)).send({
      options: [{ name: 'Colour', values: [{ label: 'Graphite', hex: '#333333' }, { label: 'Rose', hex: '#e5b5b5', priceDelta: 5 }] }],
      images: ['/img/products/acc-001.svg', 'https://example.com/photo.jpg'],
    });
    assert.equal(res.status, 200, res.body.message);
    assert.equal(res.body.item.options[0].values[1].priceDelta, 5);
    res = await api().put(`/api/admin/items/${item._id}`).set(auth(admin)).send({ options: [{ name: 'Colour', values: [{ label: 'X', hex: 'red' }] }] });
    assert.equal(res.status, 400);
    res = await api().put(`/api/admin/items/${item._id}`).set(auth(admin)).send({ images: ['javascript:alert(1)'] });
    assert.equal(res.status, 400);
  });
});

describe('checkout and payment', () => {
  test('approved order reduces stock, empties cart, appears in history; every 3rd payment is denied', async () => {
    PaymentGatewayFactory.set(PaymentGatewayFactory.create('local'));
    const { token } = await newCustomer({ card: CARD });
    const item = items.find((i) => i.quantity >= 10);
    const stockBefore = (await api().get(`/api/items/${item._id}`)).body.item.quantity;

    const results = [];
    for (let n = 1; n <= 3; n += 1) {
      await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: 1 });
      results.push(await api().post('/api/orders/checkout').set(auth(token)).send({ useSavedShipping: true, useSavedCard: true, card: { cvv: '123' } }));
    }
    assert.deepEqual(results.map((r) => r.status), [201, 201, 402]);
    assert.equal(results[2].body.message, 'Credit Card Authorization Failed.');

    const order = results[0].body.order;
    assert.equal(order.status, 'paid');
    assert.equal(order.taxRate, 0.13);
    assert.equal(order.total, Math.round((order.subtotal + order.shippingCost + order.tax) * 100) / 100);

    // 2 approved orders -> stock down by exactly 2 (the denied one was rolled back)
    const stockAfter = (await api().get(`/api/items/${item._id}`)).body.item.quantity;
    assert.equal(stockAfter, stockBefore - 2);

    // denied payment leaves the cart intact so the user can retry
    const cart = await api().get('/api/cart').set(auth(token));
    assert.equal(cart.body.cart.itemCount, 1);
    const retry = await api().post('/api/orders/checkout').set(auth(token)).send({ useSavedShipping: true, shippingAddress: ADDRESS, card: CARD });
    assert.equal(retry.status, 201);
    assert.equal((await api().get('/api/cart').set(auth(token))).body.cart.itemCount, 0);

    const history = await api().get('/api/users/me/orders').set(auth(token));
    assert.equal(history.body.orders.length, 3);
  });

  test('temporary shipping/card and saving them to the profile', async () => {
    PaymentGatewayFactory.set(PaymentGatewayFactory.create('local'));
    const { token } = await newCustomer();
    await api().post('/api/cart/items').set(auth(token)).send({ itemId: items[2]._id, quantity: 1 });
    const qc = { ...ADDRESS, city: 'Montreal', province: 'QC', postalCode: 'H3B 1E2' };
    const res = await api().post('/api/orders/checkout').set(auth(token)).send({ shippingAddress: qc, card: CARD, saveToProfile: true });
    assert.equal(res.status, 201);
    assert.equal(res.body.order.taxRate, 0.14975);
    const me = await api().get('/api/users/me').set(auth(token));
    assert.equal(me.body.user.shippingAddress.province, 'QC');
    assert.equal(me.body.user.card.last4, '4242');
  });

  test('checkout validation: empty cart, missing card, bad CVV, no saved card', async () => {
    const { token } = await newCustomer();
    assert.equal((await api().post('/api/orders/checkout').set(auth(token)).send({ useSavedShipping: true })).status, 400);
    await api().post('/api/cart/items').set(auth(token)).send({ itemId: items[3]._id, quantity: 1 });
    const noCard = await api().post('/api/orders/checkout').set(auth(token)).send({ useSavedShipping: true });
    assert.equal(noCard.status, 400);
    const badCvv = await api().post('/api/orders/checkout').set(auth(token)).send({ useSavedShipping: true, card: { ...CARD, cvv: '1' } });
    assert.match(badCvv.body.message, /CVV/);
    const noSaved = await api().post('/api/orders/checkout').set(auth(token)).send({ useSavedShipping: true, useSavedCard: true, card: { cvv: '123' } });
    assert.match(noSaved.body.message, /no saved card/);
  });

  test('ordering more than stock (after someone else bought it) -> 409', async () => {
    PaymentGatewayFactory.set(PaymentGatewayFactory.create('local'));
    const low = items.find((i) => i.quantity >= 2 && i.quantity <= 3);
    const a = await newCustomer({ card: CARD });
    const b = await newCustomer({ card: CARD });
    await api().post('/api/cart/items').set(auth(a.token)).send({ itemId: low._id, quantity: low.quantity });
    await api().post('/api/cart/items').set(auth(b.token)).send({ itemId: low._id, quantity: low.quantity });
    const first = await api().post('/api/orders/checkout').set(auth(a.token)).send({ useSavedShipping: true, useSavedCard: true, card: { cvv: '123' } });
    assert.equal(first.status, 201);
    const second = await api().post('/api/orders/checkout').set(auth(b.token)).send({ useSavedShipping: true, useSavedCard: true, card: { cvv: '123' } });
    assert.equal(second.status, 409);
    assert.equal(second.body.details.problems[0].available, 0);
  });

  test('users cannot read other users\' orders', async () => {
    const { orders } = (await api().get('/api/users/me/orders').set(auth(alice))).body;
    const { token } = await newCustomer();
    assert.equal((await api().get(`/api/orders/${orders[0]._id}`).set(auth(token))).status, 404);
    assert.equal((await api().get(`/api/orders/${orders[0]._id}`).set(auth(alice))).status, 200);
  });
});

describe('administration', () => {
  test('customers get 403 on admin routes', async () => {
    assert.equal((await api().get('/api/admin/sales').set(auth(alice))).status, 403);
  });

  test('sales history filters by customer, product and date; order details', async () => {
    const all = await api().get('/api/admin/sales?limit=100').set(auth(admin));
    assert.ok(all.body.total >= 7);
    const aliceId = all.body.orders.find((o) => o.customer.email === 'alice@example.com').userId;
    const byCustomer = await api().get(`/api/admin/sales?customerId=${aliceId}&limit=100`).set(auth(admin));
    assert.ok(byCustomer.body.orders.every((o) => o.userId === aliceId));
    const itemId = all.body.orders[0].items[0].itemId;
    const byItem = await api().get(`/api/admin/sales?itemId=${itemId}`).set(auth(admin));
    assert.ok(byItem.body.orders.every((o) => o.items.some((l) => l.itemId === itemId)));
    const today = new Date().toISOString().slice(0, 10);
    const byDate = await api().get(`/api/admin/sales?from=${today}&to=${today}`).set(auth(admin));
    assert.ok(byDate.body.orders.every((o) => new Date(o.createdAt).toISOString().slice(0, 10) === today));
    assert.equal((await api().get('/api/admin/sales?from=2026-13-45').set(auth(admin))).status, 400);
    const detail = await api().get(`/api/admin/sales/${all.body.orders[0]._id}`).set(auth(admin));
    assert.ok(detail.body.order.items[0].price);
    const summary = await api().get('/api/admin/sales/summary').set(auth(admin));
    assert.ok(summary.body.revenue > 0 && summary.body.byCategory.length > 0);
  });

  test('inventory: add item, set qty/price, adjust stock, history is recorded', async () => {
    const created = await api().post('/api/admin/items').set(auth(admin)).send({ name: 'USB-C Hub', description: '7-in-1 hub', category: 'Accessories', brand: 'Anker', price: 59.99, quantity: 10 });
    assert.equal(created.status, 201);
    const id = created.body.item._id;
    assert.equal((await api().get(`/api/items/${id}`)).body.item.quantity, 10);

    const upd = await api().put(`/api/admin/items/${id}`).set(auth(admin)).send({ price: 49.99, quantity: 12 });
    assert.equal(upd.body.item.price, 49.99);
    const adj = await api().patch(`/api/admin/items/${id}/stock`).set(auth(admin)).send({ change: -5 });
    assert.equal(adj.body.item.quantity, 7);
    const tooMuch = await api().patch(`/api/admin/items/${id}/stock`).set(auth(admin)).send({ change: -50 });
    assert.equal(tooMuch.status, 400);

    const hist = await api().get(`/api/admin/inventory/history?itemId=${id}`).set(auth(admin));
    assert.deepEqual(hist.body.entries.map((e) => e.reason).sort(), ['adjustment', 'created', 'restock']);

    const bad = await api().post('/api/admin/items').set(auth(admin)).send({ name: 'x', price: -1 });
    assert.equal(bad.status, 400);
  });

  test('admin can approve a payment that was denied', async () => {
    PaymentGatewayFactory.set(PaymentGatewayFactory.create('local'));
    const { token } = await newCustomer({ card: CARD });
    const item = items.find((i) => i.quantity >= 10);
    let denied;
    for (let n = 0; n < 3 && !denied; n += 1) {
      await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: 1 });
      const r = await api().post('/api/orders/checkout').set(auth(token)).send({ useSavedShipping: true, useSavedCard: true, card: { cvv: '123' } });
      if (r.status === 402) denied = r.body.details.orderId;
    }
    assert.ok(denied);
    const before = (await api().get(`/api/items/${item._id}`)).body.item.quantity;
    const ok = await api().post(`/api/admin/sales/${denied}/approve`).set(auth(admin));
    assert.equal(ok.status, 200);
    assert.equal(ok.body.order.status, 'paid');
    assert.equal((await api().get(`/api/items/${item._id}`)).body.item.quantity, before - 1);
    assert.equal((await api().get('/api/cart').set(auth(token))).body.cart.itemCount, 0);
    assert.equal((await api().post(`/api/admin/sales/${denied}/approve`).set(auth(admin))).status, 409);
  });

  test('customer accounts: list, view with history, update info', async () => {
    const list = await api().get('/api/admin/users?q=alice').set(auth(admin));
    const aliceUser = list.body.users[0];
    assert.equal(aliceUser.email, 'alice@example.com');
    const view = await api().get(`/api/admin/users/${aliceUser._id}`).set(auth(admin));
    assert.ok(view.body.orders.length >= 3);
    const upd = await api().put(`/api/admin/users/${aliceUser._id}`).set(auth(admin)).send({ shippingAddress: { ...ADDRESS, city: 'Ottawa', postalCode: 'K1A 0B1' }, card: CARD });
    assert.equal(upd.body.user.shippingAddress.city, 'Ottawa');
    assert.equal(upd.body.user.card.last4, '4242');
    assert.equal((await api().put(`/api/admin/users/${aliceUser._id}`).set(auth(admin)).send({ role: 'owner' })).status, 400);
  });
});

describe('cancel and return orders', () => {
  const { MailerFactory, ConsoleMailer } = require('../src/services/mail/MailerFactory');
  test('reasons list is public', async () => {
    const res = await api().get('/api/orders/reasons');
    assert.equal(res.status, 200);
    assert.ok(res.body.cancel.includes('Ordered by mistake'));
    assert.ok(res.body.return.includes('Item arrived damaged'));
  });

  test('a new order can be cancelled with a reason: stock back, refund recorded, email sent, not in revenue', async () => {
    const mailer = new ConsoleMailer();
    MailerFactory.set(mailer);
    PaymentGatewayFactory.set(PaymentGatewayFactory.create('local'));
    const { token } = await newCustomer({ card: CARD });
    const item = items.find((i) => i.quantity >= 5);
    const before = (await api().get(`/api/items/${item._id}`)).body.item.quantity;
    await api().post('/api/cart/items').set(auth(token)).send({ itemId: item._id, quantity: 2 });
    const placed = await api().post('/api/orders/checkout').set(auth(token)).send({ useSavedShipping: true, useSavedCard: true, card: { cvv: '123' } });
    assert.equal(placed.status, 201);
    const o = placed.body.order;
    assert.equal(o.lifecycle.stage, 'processing');
    assert.equal(o.lifecycle.canCancel, true);
    assert.equal(o.lifecycle.canReturn, false);

    assert.equal((await api().post(`/api/orders/${o._id}/cancel`).set(auth(token)).send({ reason: 'Because' })).status, 400);
    assert.equal((await api().post(`/api/orders/${o._id}/cancel`).set(auth(token)).send({ reason: 'Other' })).status, 400); // Other needs a comment
    assert.equal((await api().post(`/api/orders/${o._id}/cancel`).set(auth(alice)).send({ reason: 'Ordered by mistake' })).status, 404); // not hers
    assert.equal((await api().post(`/api/orders/${o._id}/return`).set(auth(token)).send({ reason: 'Item arrived damaged' })).status, 409); // not shipped yet

    const res = await api().post(`/api/orders/${o._id}/cancel`).set(auth(token)).send({ reason: 'Ordered by mistake', note: 'wrong colour' });
    assert.equal(res.status, 200, res.body.message);
    assert.equal(res.body.order.status, 'cancelled');
    assert.equal(res.body.order.lifecycle.label, 'Cancelled');
    assert.equal(res.body.order.cancellation.reason, 'Ordered by mistake');
    assert.equal(res.body.order.cancellation.refund, o.total);
    assert.equal((await api().get(`/api/items/${item._id}`)).body.item.quantity, before);
    assert.equal((await api().post(`/api/orders/${o._id}/cancel`).set(auth(token)).send({ reason: 'Ordered by mistake' })).status, 409);

    await new Promise((r) => setTimeout(r, 20));
    assert.ok(mailer.outbox.some((m) => m.subject === `Order cancelled: ${o.orderNumber}`));
    const history = (await api().get('/api/users/me/orders').set(auth(token))).body.orders;
    assert.equal(history[0].lifecycle.stage, 'cancelled');
    const paid = (await api().get('/api/admin/sales?status=paid&limit=100').set(auth(admin))).body.orders;
    assert.ok(!paid.some((x) => x._id === o._id));
    assert.ok((await api().get('/api/admin/sales?status=cancelled').set(auth(admin))).body.orders.some((x) => x._id === o._id));
  });

  test('a delivered order can be returned; admin refunds it when the items arrive', async () => {
    const history = (await api().get('/api/users/me/orders').set(auth(alice))).body.orders;
    const o = history.find((x) => x.lifecycle.canReturn);
    assert.ok(o, 'alice has a delivered order within 30 days');
    assert.equal(o.lifecycle.stage, 'delivered');
    assert.equal((await api().post(`/api/orders/${o._id}/cancel`).set(auth(alice)).send({ reason: 'Ordered by mistake' })).status, 409);

    const res = await api().post(`/api/orders/${o._id}/return`).set(auth(alice)).send({ reason: 'Item arrived damaged', note: 'screen cracked' });
    assert.equal(res.status, 200, res.body.message);
    assert.match(res.body.order.returnRequest.rma, /^RMA-/);
    assert.equal(res.body.order.lifecycle.stage, 'return_requested');
    assert.equal((await api().post(`/api/orders/${o._id}/return`).set(auth(alice)).send({ reason: 'Item arrived damaged' })).status, 409);

    const open = (await api().get('/api/admin/sales?status=return_requested').set(auth(admin))).body.orders;
    assert.ok(open.some((x) => x._id === o._id));
    const line = o.items[0];
    const before = (await api().get(`/api/items/${line.itemId}`)).body.item.quantity;
    assert.equal((await api().post(`/api/admin/sales/${o._id}/return/approve`).set(auth(alice))).status, 403);
    const done = await api().post(`/api/admin/sales/${o._id}/return/approve`).set(auth(admin));
    assert.equal(done.status, 200, done.body.message);
    assert.equal(done.body.order.status, 'refunded');
    assert.equal((await api().get(`/api/items/${line.itemId}`)).body.item.quantity, before + line.quantity);
    assert.equal((await api().post(`/api/admin/sales/${o._id}/return/approve`).set(auth(admin))).status, 409);
  });

  test('chat explains returns and links to orders that qualify', async () => {
    const guest = await api().post('/api/chat').send({ message: 'Returns' });
    assert.match(guest.body.reply, /30 days/);
    assert.ok(guest.body.actions.some((a) => a.href === 'login.html'));
    const signedIn = await api().post('/api/chat').set(auth(alice)).send({ message: 'how do I return something' });
    assert.match(signedIn.body.reply, /RMA|return/i);
    assert.ok(signedIn.body.actions.length >= 1);
    const cancel = await api().post('/api/chat').set(auth(alice)).send({ message: 'Cancel an order' });
    assert.match(cancel.body.reply, /cancel/i);
  });
});

describe('single admin account', () => {
  test('only ADMIN_EMAIL becomes an admin when it registers; everyone else is a customer', async () => {
    const config = require('../src/config');
    const old = config.adminEmail;
    const adminEmail = `boss${Date.now()}@test.ca`;
    config.adminEmail = adminEmail;
    try {
      const boss = await newCustomer({ email: adminEmail.toUpperCase() });
      assert.equal(boss.user.role, 'admin');
      assert.equal((await api().get('/api/admin/sales').set(auth(boss.token))).status, 200);
      const other = await newCustomer();
      assert.equal(other.user.role, 'customer');
      assert.equal((await api().get('/api/admin/sales').set(auth(other.token))).status, 403);
    } finally {
      config.adminEmail = old;
    }
  });

  test('a real deployment loads no demo accounts', async () => {
    const config = require('../src/config');
    assert.equal(config.demoUsers, true); // tests only
    const { PEOPLE } = require('../scripts/seedData');
    assert.ok(PEOPLE.every((p) => /@(example\.com|estore\.test)$/.test(p.email)));
  });
});

describe('French (Canada)', () => {
  test('products carry a French description', async () => {
    const res = await api().get('/api/items?limit=100');
    const FR = require('../scripts/products-fr');
    const seeded = res.body.items.filter((i) => FR[i.sku]);
    const withFr = seeded.filter((i) => i.descriptionFr === FR[i.sku]);
    assert.ok(seeded.length >= 38);
    assert.equal(withFr.length, seeded.length);
    assert.match(withFr[0].descriptionFr, /[a-zàâçéèêëîïôûùüÿœ]/i);
  });

  test('chat answers in French when the page is in French', async () => {
    const fr = (message, a) => { const r = api().post('/api/chat').set('Accept-Language', 'fr-CA'); return (a ? r.set(auth(a)) : r).send({ message }); };
    const ret = await fr('Retours');
    assert.match(ret.body.reply, /gratuits dans les 30 jours/);
    assert.ok(ret.body.actions.some((x) => x.label === 'Se connecter'));
    assert.match((await fr('Suivre ma commande', alice)).body.reply, /Votre dernière commande est SY-/);
    const cheap = await fr('portables moins de 1000');
    assert.match(cheap.body.reply, /portables à moins de 1000 \$/);
    assert.ok(cheap.body.products.every((p) => p.price <= 1000));
    assert.match((await fr('livraison')).body.reply, /gratuite/);
    assert.equal((await fr('Terminer')).body.end, true);
    assert.deepEqual((await fr('blabla')).body.suggestions.slice(0, 2), ['Portables à moins de 1000 $', 'Suivre ma commande']);
    // English stays English
    assert.match((await api().post('/api/chat').send({ message: 'Returns' })).body.reply, /Returns are free/);
  });

  test('the account remembers the language, and emails use it', async () => {
    const { MailerFactory, ConsoleMailer } = require('../src/services/mail/MailerFactory');
    const mailer = new ConsoleMailer();
    MailerFactory.set(mailer);
    const reg = await newCustomer({ language: 'fr' });
    const email = reg.user.email;
    assert.equal(reg.user.language, 'fr');
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(mailer.outbox.some((m) => m.to === email && m.subject === 'Votre code de vérification Stack@York'));
    const upd = await api().put('/api/users/me').set(auth(reg.token)).send({ language: 'en' });
    assert.equal(upd.body.user.language, 'en');
    assert.equal((await api().put('/api/users/me').set(auth(reg.token)).send({ language: 'de' })).status, 400);
  });
});

describe('misc', () => {
  test('chatbot answers FAQ and product questions', async () => {
    const faq = await api().post('/api/chat').send({ message: 'how much is shipping' });
    assert.match(faq.body.reply, /Shipping/);
    const prod = await api().post('/api/chat').send({ message: 'headphones under 450' });
    assert.ok(prod.body.products.every((p) => p.price <= 450));
    assert.equal((await api().post('/api/chat').send({})).status, 400);
  });

  test('unknown API route -> 404 JSON', async () => {
    const res = await api().get('/api/nope');
    assert.equal(res.status, 404);
    assert.equal(res.body.status, 'error');
  });
});
