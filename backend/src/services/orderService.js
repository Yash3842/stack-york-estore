/**
 * Ordering: checkout and order lookup.
 *
 * Checkout steps
 *  1. Load the user's server-side cart and re-check stock.
 *  2. Work out shipping/billing address and card (saved or temporary).
 *  3. Reserve stock atomically, line by line (rolled back if any line fails).
 *  4. Ask the payment gateway to authorize the total.
 *     - Denied: put the stock back, record the failed attempt, return 402
 *       "Credit Card Authorization Failed." - the cart is untouched so the
 *       customer can try again or quit.
 *     - Approved: save the order, empty the cart, notify inventory observers.
 */
const DAOFactory = require('../dao/DAOFactory');
const AppError = require('../utils/AppError');
const v = require('../utils/validators');
const { taxRateFor, round2 } = require('../utils/tax');
const { orderNumber } = require('../utils/ids');
const { hydrate } = require('./cartService');
const opt = require('../utils/options');
const { PaymentGatewayFactory } = require('./payment/PaymentGatewayFactory');
const { InventorySubject } = require('../events/InventorySubject');

const FREE_SHIPPING_OVER = 100;
const SHIPPING_FEE = 9.99;
const FAILED_MESSAGE = 'Credit Card Authorization Failed.';

const orders = () => DAOFactory.get('order');
const items = () => DAOFactory.get('item');
const carts = () => DAOFactory.get('cart');
const users = () => DAOFactory.get('user');

function shippingFor(subtotal) {
  return subtotal >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;
}

function resolveAddresses(user, body) {
  let shippingAddress;
  if (body.useSavedShipping) {
    if (!user.shippingAddress) throw AppError.badRequest('You have no saved shipping address - please enter one');
    shippingAddress = user.shippingAddress;
  } else {
    shippingAddress = v.address(body.shippingAddress, 'Shipping address');
  }

  let billingAddress = shippingAddress;
  if (body.useSavedBilling) {
    if (!user.billingAddress) throw AppError.badRequest('You have no saved billing address - please enter one');
    billingAddress = user.billingAddress;
  } else if (body.billingAddress) {
    billingAddress = v.address(body.billingAddress, 'Billing address');
  }
  return { shippingAddress, billingAddress };
}

function resolveCard(user, body) {
  if (body.useSavedCard) {
    if (!user.card) throw AppError.badRequest('You have no saved card - please enter card details');
    const cvv = v.cvv(body.card?.cvv ?? body.cvv);
    return {
      masked: user.card,
      request: { savedCard: true, cardholderName: user.card.cardholderName, brand: user.card.brand, last4: user.card.last4, expiryMonth: user.card.expiryMonth, expiryYear: user.card.expiryYear, cvv },
    };
  }
  const card = v.card(body.card, { requireCvv: true });
  return { masked: v.maskCard(card), full: card, request: { ...card } };
}

function priceLines(cart) {
  const subtotal = round2(cart.items.reduce((s, l) => s + l.lineTotal, 0));
  return subtotal;
}

/** Reserves stock for every line; on any failure, undoes what was reserved. */
async function reserveStock(lines) {
  const done = [];
  for (const line of lines) {
    const updated = await items().decrementStock(line.item._id, line.quantity);
    if (!updated) {
      await Promise.all(done.map((d) => items().restoreStock(d.item._id, d.quantity)));
      const fresh = await items().findById(line.item._id);
      throw AppError.conflict(`Not enough stock: ${line.item.name}`, {
        problems: [{ itemId: line.item._id, name: line.item.name, requested: line.quantity, available: fresh ? fresh.quantity : 0 }],
      });
    }
    done.push({ ...line, updated });
  }
  return done;
}

async function checkout(userId, body = {}) {
  if (!v.isPlainObject(body)) throw AppError.badRequest('Request body must be an object');
  const user = await users().findById(userId);
  if (!user) throw AppError.unauthorized();

  const cart = await hydrate(userId);
  if (!cart.items.length) throw AppError.badRequest('Your cart is empty');
  if (cart.hasStockProblems) {
    throw AppError.conflict('Not enough stock for some items in your cart', {
      problems: cart.items.filter((l) => l.exceedsStock).map((l) => ({ itemId: l.item._id, name: l.item.name, requested: l.quantity, available: l.item.quantity })),
    });
  }

  const { shippingAddress, billingAddress } = resolveAddresses(user, body);
  const card = resolveCard(user, body);

  const subtotal = priceLines(cart);
  const shippingCost = shippingFor(subtotal);
  const taxRate = taxRateFor(shippingAddress.province);
  const tax = round2((subtotal + shippingCost) * taxRate);
  const total = round2(subtotal + shippingCost + tax);

  const orderLines = cart.items.map((l) => ({
    itemId: l.item._id, name: l.item.name, brand: l.item.brand, category: l.item.category,
    imageUrl: l.imageUrl || l.item.imageUrl, price: l.unitPrice, options: l.options || {}, quantity: l.quantity, lineTotal: l.lineTotal,
  }));
  const base = {
    userId,
    customer: { name: `${user.firstName} ${user.lastName}`, email: user.email },
    items: orderLines, subtotal, shippingCost, taxRate, tax, total, shippingAddress, billingAddress,
  };

  const reserved = await reserveStock(cart.items);

  let result;
  try {
    result = await PaymentGatewayFactory.get().authorize({ amount: total, currency: 'CAD', ...card.request });
  } catch (err) {
    await Promise.all(reserved.map((r) => items().restoreStock(r.item._id, r.quantity)));
    throw err;
  }

  if (!result.approved) {
    await Promise.all(reserved.map((r) => items().restoreStock(r.item._id, r.quantity)));
    const failed = await orders().create({
      ...base, orderNumber: orderNumber(), status: 'payment_failed',
      payment: { brand: card.masked.brand, last4: card.masked.last4, message: FAILED_MESSAGE },
    });
    throw new AppError(402, FAILED_MESSAGE, { orderId: failed._id });
  }

  const order = await orders().create({
    ...base, orderNumber: orderNumber(), status: 'paid',
    payment: { brand: card.masked.brand, last4: card.masked.last4, authorizationId: result.authorizationId },
  });
  await carts().save(userId, []);
  require('./accountService').sendOrderConfirmation(user, order); // not awaited: email must not slow checkout

  for (const r of reserved) {
    await InventorySubject.notify({ item: r.updated, change: -r.quantity, reason: 'sale', by: user.email, note: order.orderNumber });
  }

  if (body.saveToProfile) {
    const patch = { shippingAddress, billingAddress };
    if (card.full) patch.card = card.masked;
    await users().update(userId, patch);
  }
  return order;
}

async function getOwnOrder(userId, orderId, { isAdmin = false } = {}) {
  v.objectId(orderId, 'Order id');
  const order = await orders().findById(orderId);
  if (!order || (!isAdmin && order.userId !== userId)) throw AppError.notFound('Order not found');
  return order;
}

/**
 * Admin override for a denied payment (bonus feature): re-reserves the stock,
 * marks the order paid and removes those items from the customer's cart.
 */
async function approveFailedPayment(orderId, admin) {
  v.objectId(orderId, 'Order id');
  const order = await orders().findById(orderId);
  if (!order) throw AppError.notFound('Order not found');
  if (order.status !== 'payment_failed') throw AppError.conflict('Only orders with a failed payment can be approved');

  const lines = order.items.map((l) => ({ item: { _id: l.itemId, name: l.name }, quantity: l.quantity }));
  const reserved = await reserveStock(lines);
  const updated = await orders().update(orderId, {
    status: 'paid',
    payment: { ...order.payment, authorizationId: `ADMIN-${Date.now().toString(36).toUpperCase()}`, message: `Approved manually by ${admin.email}` },
  });
  for (const r of reserved) {
    await InventorySubject.notify({ item: r.updated, change: -r.quantity, reason: 'sale', by: admin.email, note: `${order.orderNumber} (payment approved by admin)` });
  }
  const cart = await carts().findByUser(order.userId);
  const keyOf = (id, o) => opt.lineKey(id, o || {});
  const left = cart.items
    .map((c) => {
      const line = order.items.find((l) => keyOf(l.itemId, l.options) === keyOf(c.itemId, c.options));
      return line ? { ...c, quantity: c.quantity - line.quantity } : c;
    })
    .filter((c) => c.quantity > 0);
  await carts().save(order.userId, left);
  return updated;
}

module.exports = { checkout, getOwnOrder, approveFailedPayment, shippingFor, FAILED_MESSAGE, FREE_SHIPPING_OVER, SHIPPING_FEE };
