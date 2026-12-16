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

/*
 * After-sale lifecycle (no real courier, so stages follow the order's age):
 *   processing  - first CANCEL_WINDOW_HOURS: the customer can cancel (full refund, stock goes back)
 *   shipped     - until DELIVERED_AFTER_DAYS
 *   delivered   - the customer can request a return until RETURN_WINDOW_DAYS after the order
 *   return_requested -> refunded (an admin approves the return when the item comes back)
 *   cancelled
 */
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const CANCEL_WINDOW_HOURS = Number(process.env.CANCEL_WINDOW_HOURS) || 24;
const DELIVERED_AFTER_DAYS = 3;
const RETURN_WINDOW_DAYS = 30;
const CANCEL_REASONS = [
  'Ordered by mistake',
  'Found a better price elsewhere',
  'Delivery will take too long',
  'Need to change the shipping address',
  'Need to change the payment method',
  'Want a different colour or storage option',
  'No longer needed',
  'Other',
];
const RETURN_REASONS = [
  'No longer needed / changed my mind',
  'Item arrived damaged',
  'Item is defective or does not work',
  'Wrong item was sent',
  'Item does not match the description',
  'Missing parts or accessories',
  'Found a better price elsewhere',
  'Other',
];
const STAGE_LABELS = {
  processing: 'Processing', shipped: 'Shipped', delivered: 'Delivered', return_requested: 'Return requested',
  refunded: 'Returned & refunded', cancelled: 'Cancelled', payment_failed: 'Payment failed',
};

/** Works out where an order is and what the customer may do with it. */
function lifecycle(order, now = Date.now()) {
  const placed = new Date(order.createdAt).getTime();
  const age = now - placed;
  let stage;
  if (order.status === 'cancelled') stage = 'cancelled';
  else if (order.status === 'refunded') stage = 'refunded';
  else if (order.status === 'payment_failed') stage = 'payment_failed';
  else if (order.returnRequest) stage = 'return_requested';
  else if (age < CANCEL_WINDOW_HOURS * HOUR) stage = 'processing';
  else if (age < DELIVERED_AFTER_DAYS * DAY) stage = 'shipped';
  else stage = 'delivered';
  const returnBy = new Date(placed + RETURN_WINDOW_DAYS * DAY);
  return {
    stage,
    label: STAGE_LABELS[stage],
    canCancel: stage === 'processing',
    cancelBy: new Date(placed + CANCEL_WINDOW_HOURS * HOUR),
    canReturn: stage === 'delivered' && now <= returnBy.getTime(),
    returnBy,
    shipsBy: new Date(placed + CANCEL_WINDOW_HOURS * HOUR),
    deliveredBy: new Date(placed + DELIVERED_AFTER_DAYS * DAY),
  };
}

const withLifecycle = (order) => (order ? { ...order, lifecycle: lifecycle(order) } : order);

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
  require('./accountService').sendOrderConfirmation(user, withLifecycle(order)); // not awaited: email must not slow checkout

  for (const r of reserved) {
    await InventorySubject.notify({ item: r.updated, change: -r.quantity, reason: 'sale', by: user.email, note: order.orderNumber });
  }

  if (body.saveToProfile) {
    const patch = { shippingAddress, billingAddress };
    if (card.full) patch.card = card.masked;
    await users().update(userId, patch);
  }
  return withLifecycle(order);
}

async function getOwnOrder(userId, orderId, { isAdmin = false } = {}) {
  v.objectId(orderId, 'Order id');
  const order = await orders().findById(orderId);
  if (!order || (!isAdmin && order.userId !== userId)) throw AppError.notFound('Order not found');
  return withLifecycle(order);
}

function reasonFrom(body, list, what) {
  if (!v.isPlainObject(body)) throw AppError.badRequest('Request body must be an object');
  const reason = v.str(body.reason, `${what} reason`, { max: 100 });
  if (!list.includes(reason)) throw AppError.badRequest(`Please choose a ${what.toLowerCase()} reason from the list`);
  const note = body.note == null || body.note === '' ? '' : v.str(body.note, 'Comment', { max: 500 });
  if (reason === 'Other' && !note) throw AppError.badRequest('Please tell us a little more in the comment box');
  return { reason, note };
}

/** Customer cancels an order that has not shipped yet: stock goes back and the full amount is refunded. */
async function cancelOrder(userId, orderId, body = {}) {
  const order = await getOwnOrder(userId, orderId);
  const { reason, note } = reasonFrom(body, CANCEL_REASONS, 'Cancellation');
  if (!order.lifecycle.canCancel) {
    throw AppError.conflict(order.lifecycle.stage === 'cancelled'
      ? 'This order is already cancelled'
      : `This order can no longer be cancelled (status: ${order.lifecycle.label}).${order.lifecycle.canReturn ? ' You can request a return instead.' : ''}`);
  }
  const user = await users().findById(userId);
  const by = user?.email || 'customer';
  const updated = await orders().update(orderId, {
    status: 'cancelled',
    cancellation: { reason, note, at: new Date(), by, refund: order.total },
  });
  for (const l of order.items) {
    const item = await items().restoreStock(l.itemId, l.quantity);
    if (item) await InventorySubject.notify({ item, change: l.quantity, reason: 'cancellation', by, note: order.orderNumber });
  }
  const result = withLifecycle(updated);
  if (user) require('./accountService').sendOrderUpdate(user, result, 'cancelled');
  return result;
}

/** Customer asks to return a delivered order (within 30 days). An admin refunds it when it comes back. */
async function requestReturn(userId, orderId, body = {}) {
  const order = await getOwnOrder(userId, orderId);
  const { reason, note } = reasonFrom(body, RETURN_REASONS, 'Return');
  if (!order.lifecycle.canReturn) {
    const s = order.lifecycle.stage;
    let why = `This order can't be returned (status: ${order.lifecycle.label}).`;
    if (s === 'processing') why = "This order hasn't shipped yet - you can cancel it instead.";
    else if (s === 'shipped') why = 'This order is on its way. You can request a return once it is delivered.';
    else if (s === 'return_requested') why = 'A return has already been requested for this order.';
    else if (s === 'delivered') why = `The 30-day return window for this order ended on ${order.lifecycle.returnBy.toISOString().slice(0, 10)}.`;
    throw AppError.conflict(why);
  }
  const rma = `RMA-${order.orderNumber.split('-').slice(1).join('-')}`;
  const updated = await orders().update(orderId, {
    returnRequest: { rma, reason, note, status: 'requested', requestedAt: new Date(), refund: order.total },
  });
  const result = withLifecycle(updated);
  const user = await users().findById(userId);
  if (user) require('./accountService').sendOrderUpdate(user, result, 'return_requested');
  return result;
}

/** Admin: the returned items arrived - put them back in stock and refund the customer. */
async function approveReturn(orderId, admin) {
  v.objectId(orderId, 'Order id');
  const order = await orders().findById(orderId);
  if (!order) throw AppError.notFound('Order not found');
  if (order.returnRequest?.status !== 'requested') throw AppError.conflict('This order has no open return request');
  const updated = await orders().update(orderId, {
    status: 'refunded',
    returnRequest: { ...order.returnRequest, status: 'refunded', refundedAt: new Date(), approvedBy: admin.email },
  });
  for (const l of order.items) {
    const item = await items().restoreStock(l.itemId, l.quantity);
    if (item) await InventorySubject.notify({ item, change: l.quantity, reason: 'return', by: admin.email, note: `${order.orderNumber} (${order.returnRequest.rma})` });
  }
  const result = withLifecycle(updated);
  const user = await users().findById(order.userId);
  if (user) require('./accountService').sendOrderUpdate(user, result, 'refunded');
  return result;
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
  return withLifecycle(updated);
}

module.exports = {
  checkout, getOwnOrder, approveFailedPayment, cancelOrder, requestReturn, approveReturn, lifecycle, withLifecycle,
  shippingFor, FAILED_MESSAGE, FREE_SHIPPING_OVER, SHIPPING_FEE, CANCEL_REASONS, RETURN_REASONS, RETURN_WINDOW_DAYS, CANCEL_WINDOW_HOURS,
};
