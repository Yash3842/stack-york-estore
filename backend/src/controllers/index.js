/**
 * Controllers - the "C" in MVC. Each one reads the request, calls a service
 * (the model / business logic) and sends JSON back. No database access and
 * no business rules live here.
 */
const authService = require('../services/authService');
const userService = require('../services/userService');
const catalogService = require('../services/catalogService');
const cartService = require('../services/cartService');
const orderService = require('../services/orderService');
const adminService = require('../services/adminService');
const chatService = require('../services/chatService');
const mediaService = require('../services/mediaService');
const accountService = require('../services/accountService');
const wishlistService = require('../services/wishlistService');
const { MailerFactory } = require('../services/mail/MailerFactory');
const { PaymentGatewayFactory } = require('../services/payment/PaymentGatewayFactory');
const v = require('../utils/validators');
const AppError = require('../utils/AppError');

const ok = (res, data, code = 200) => res.status(code).json({ status: 'ok', ...data });

const auth = {
  register: async (req, res) => ok(res, await authService.register(req.body), 201),
  login: async (req, res) => ok(res, await authService.login(req.body)),
  google: async (req, res) => ok(res, await authService.loginWithGoogle(req.body)),
  config: async (_req, res) => ok(res, { googleClientId: require('../config').googleClientId || null, emailDelivers: MailerFactory.delivers }),
  sendVerification: async (req, res) => ok(res, await accountService.sendVerification(req.user._id)),
  verifyEmail: async (req, res) => ok(res, { user: await accountService.verifyEmail(req.user._id, req.body) }),
  forgotPassword: async (req, res) => ok(res, await accountService.forgotPassword(req.body)),
  resetPassword: async (req, res) => ok(res, await accountService.resetPassword(req.body)),
  logout: async (_req, res) => ok(res, { message: 'Logged out' }),
};

const users = {
  me: async (req, res) => ok(res, { user: req.user }),
  updateMe: async (req, res) => ok(res, { user: await userService.updateProfile(req.user._id, req.body) }),
  myOrders: async (req, res) => ok(res, { orders: await userService.purchaseHistory(req.user._id) }),
};

const catalog = {
  list: async (req, res) => ok(res, await catalogService.list(req.query)),
  categories: async (_req, res) => ok(res, { categories: await catalogService.categories() }),
  brands: async (req, res) => ok(res, { brands: await catalogService.brands(req.query) }),
  models: async (req, res) => ok(res, { models: await catalogService.models(req.query) }),
  get: async (req, res) => ok(res, { item: await catalogService.getItem(req.params.id) }),
  reviews: async (req, res) => ok(res, await catalogService.listReviews(req.params.id)),
  addReview: async (req, res) => ok(res, { review: await catalogService.addReview(req.params.id, req.user, req.body) }, 201),
};

const cart = {
  get: async (req, res) => ok(res, { cart: await cartService.hydrate(req.user._id) }),
  add: async (req, res) => ok(res, { cart: await cartService.addItem(req.user._id, req.body) }),
  setQuantity: async (req, res) => ok(res, { cart: await cartService.setQuantity(req.user._id, req.params.itemId, req.body) }),
  remove: async (req, res) => ok(res, { cart: await cartService.removeItem(req.user._id, req.params.itemId) }),
  clear: async (req, res) => ok(res, { cart: await cartService.clear(req.user._id) }),
  merge: async (req, res) => ok(res, await cartService.merge(req.user._id, req.body)),
};

const orders = {
  checkout: async (req, res) => ok(res, { order: await orderService.checkout(req.user._id, req.body) }, 201),
  get: async (req, res) => ok(res, { order: await orderService.getOwnOrder(req.user._id, req.params.id, { isAdmin: req.user.role === 'admin' }) }),
  reasons: async (_req, res) => ok(res, { cancel: orderService.CANCEL_REASONS, return: orderService.RETURN_REASONS, returnWindowDays: orderService.RETURN_WINDOW_DAYS, cancelWindowHours: orderService.CANCEL_WINDOW_HOURS }),
  cancel: async (req, res) => ok(res, { order: await orderService.cancelOrder(req.user._id, req.params.id, req.body) }),
  requestReturn: async (req, res) => ok(res, { order: await orderService.requestReturn(req.user._id, req.params.id, req.body) }),
};

const payment = {
  /** Same contract as the stand-alone payment-service; used by the API gateway. */
  authorize: async (req, res) => {
    const body = req.body || {};
    const amount = v.money(body.amount, 'Amount');
    if (amount <= 0) throw AppError.badRequest('Amount must be greater than 0');
    if (!body.savedCard) v.card(body, { requireCvv: true });
    const result = await PaymentGatewayFactory.get().authorize({ ...body, amount });
    if (!result.approved) return res.status(402).json({ status: 'error', approved: false, message: result.message });
    return ok(res, result);
  },
};

const admin = {
  sales: async (req, res) => ok(res, await adminService.sales(req.query)),
  summary: async (req, res) => ok(res, await adminService.salesSummary(req.query)),
  sale: async (req, res) => ok(res, { order: await adminService.getSale(req.params.orderId) }),
  approvePayment: async (req, res) => ok(res, { order: await orderService.approveFailedPayment(req.params.orderId, req.user) }),
  approveReturn: async (req, res) => ok(res, { order: await orderService.approveReturn(req.params.orderId, req.user) }),
  items: async (req, res) => ok(res, await adminService.listItems(req.query)),
  createItem: async (req, res) => ok(res, { item: await adminService.createItem(req.body, req.user) }, 201),
  updateItem: async (req, res) => ok(res, { item: await adminService.updateItem(req.params.id, req.body, req.user) }),
  adjustStock: async (req, res) => ok(res, { item: await adminService.adjustStock(req.params.id, req.body, req.user) }),
  inventoryHistory: async (req, res) => ok(res, await adminService.inventoryHistory(req.query)),
  users: async (req, res) => ok(res, await adminService.listUsers(req.query)),
  user: async (req, res) => ok(res, await adminService.getUser(req.params.id)),
  updateUser: async (req, res) => ok(res, { user: await adminService.updateUser(req.params.id, req.body) }),
  upload: async (req, res) => {
    if (!req.file) throw AppError.badRequest('Choose an image file to upload (field name "image")');
    const saved = await mediaService.save(req.file, req.user._id, { imagesOnly: true });
    ok(res, { imageUrl: saved.url }, 201);
  },
};

const wishlist = {
  get: async (req, res) => ok(res, { items: await wishlistService.get(req.user._id) }),
  add: async (req, res) => ok(res, { items: await wishlistService.add(req.user._id, req.params.itemId) }),
  remove: async (req, res) => ok(res, { items: await wishlistService.remove(req.user._id, req.params.itemId) }),
};

const media = {
  upload: async (req, res) => ok(res, { media: await mediaService.save(req.file, req.user._id) }, 201),
  /** Streams a stored file; supports byte ranges so videos can seek. */
  get: async (req, res) => {
    const m = await mediaService.get(req.params.id);
    const d = m.data;
    // Mongo returns a BSON Binary; the in-memory store returns a Uint8Array view.
    const buf = Buffer.isBuffer(d) ? d
      : d?._bsontype === 'Binary' ? Buffer.from(d.buffer)
        : ArrayBuffer.isView(d) ? Buffer.from(d.buffer, d.byteOffset, d.byteLength) : Buffer.from(d);
    res.set({ 'Content-Type': m.mime, 'Cache-Control': 'public, max-age=604800, immutable', 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' });
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') || '');
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), buf.length - 1) : buf.length - 1;
      if (start > end || start >= buf.length) { res.status(416).set('Content-Range', `bytes */${buf.length}`).end(); return; }
      res.status(206).set('Content-Range', `bytes ${start}-${end}/${buf.length}`);
      res.end(buf.subarray(start, end + 1));
      return;
    }
    res.end(buf);
  },
};

const chat = {
  reply: async (req, res) => ok(res, await chatService.reply(req.body, req.user, req.lang)),
};

module.exports = { auth, users, catalog, cart, orders, payment, admin, chat, wishlist, media };
