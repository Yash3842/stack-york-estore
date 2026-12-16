/**
 * Email verification and password reset with 6-digit one-time codes.
 *
 * Codes are random, stored only as a SHA-256 hash, expire after 15 minutes,
 * allow 5 wrong attempts, and can be re-sent at most every 30 seconds.
 * When no real mail provider is configured (MAIL_PROVIDER=console) and
 * SHOW_DEMO_CODES=true, the API also returns the code so the demo can be
 * completed without an inbox - that mode is labelled as a demo in the UI.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('../config');
const DAOFactory = require('../dao/DAOFactory');
const AppError = require('../utils/AppError');
const v = require('../utils/validators');
const { MailerFactory } = require('./mail/MailerFactory');

const users = () => DAOFactory.get('user');
const TTL_MS = 15 * 60 * 1000;
const RESEND_MS = 30 * 1000;
const MAX_ATTEMPTS = 5;

const hash = (code) => crypto.createHash('sha256').update(code).digest('hex');
const demoMode = () => !MailerFactory.delivers && config.showDemoCodes;

function emailBody(title, lead, code) {
  const text = `${lead}\n\nYour code: ${code}\n\nIt expires in 15 minutes. If you did not ask for this, you can ignore this email.\n\n- Stack@York`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px"><h2 style="font-family:Georgia,serif;font-weight:500">${title}</h2><p>${lead}</p><p style="font-size:30px;letter-spacing:6px;font-weight:bold;background:#eceedf;padding:14px 18px;border-radius:12px;display:inline-block">${code}</p><p style="color:#777">It expires in 15 minutes. If you did not ask for this, you can ignore this email.</p><p>- Stack@York</p></div>`;
  return { text, html };
}

async function issueCode(user, purpose) {
  const existing = user.codes?.[purpose];
  if (existing && Date.now() - new Date(existing.sentAt).getTime() < RESEND_MS) {
    throw new AppError(429, 'Please wait 30 seconds before asking for another code');
  }
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const codes = { ...(user.codes || {}), [purpose]: { hash: hash(code), expiresAt: new Date(Date.now() + TTL_MS), attempts: 0, sentAt: new Date() } };
  await users().update(user._id, { codes });
  const msg = purpose === 'verify'
    ? emailBody('Verify your email', `Hi ${user.firstName}, enter this code on Stack@York to verify your email address.`, code)
    : emailBody('Reset your password', `Hi ${user.firstName}, use this code to choose a new Stack@York password.`, code);
  await MailerFactory.get().send({ to: user.email, subject: purpose === 'verify' ? 'Your Stack@York verification code' : 'Your Stack@York password reset code', ...msg });
  return demoMode() ? code : undefined;
}

async function checkCode(user, purpose, code) {
  const entry = user.codes?.[purpose];
  if (!entry || new Date(entry.expiresAt).getTime() < Date.now()) throw AppError.badRequest('This code has expired. Ask for a new one.');
  if (entry.attempts >= MAX_ATTEMPTS) throw new AppError(429, 'Too many wrong attempts. Ask for a new code.');
  if (hash(code) !== entry.hash) {
    await users().update(user._id, { codes: { ...user.codes, [purpose]: { ...entry, attempts: entry.attempts + 1 } } });
    throw AppError.badRequest('That code is not correct');
  }
  const codes = { ...user.codes };
  delete codes[purpose];
  return codes;
}

const codeField = (value) => {
  const code = String(value ?? '').trim();
  if (!/^\d{6}$/.test(code)) throw AppError.badRequest('Enter the 6-digit code from the email');
  return code;
};

async function sendVerification(userId) {
  const user = await users().findById(userId, { withSecrets: true });
  if (!user) throw AppError.notFound('User not found');
  if (user.emailVerified) return { sent: false, alreadyVerified: true };
  const demoCode = await issueCode(user, 'verify');
  return { sent: true, delivered: MailerFactory.delivers, demoCode };
}

async function verifyEmail(userId, body = {}) {
  const code = codeField(body.code);
  const user = await users().findById(userId, { withSecrets: true });
  if (!user) throw AppError.notFound('User not found');
  if (user.emailVerified) return users().findById(userId);
  const codes = await checkCode(user, 'verify', code);
  return users().update(userId, { emailVerified: true, codes });
}

/** Always answers the same way, so it cannot be used to discover which emails have accounts. */
async function forgotPassword(body = {}) {
  const email = v.email(body.email);
  const user = await users().findByEmail(email, { withPassword: true });
  let demoCode;
  if (user) {
    try { demoCode = await issueCode(user, 'reset'); } catch (err) { if (err.statusCode !== 429) throw err; }
  }
  return { message: 'If an account exists for that email, we sent it a 6-digit code.', delivered: MailerFactory.delivers, demoCode };
}

async function resetPassword(body = {}) {
  const email = v.email(body.email);
  const code = codeField(body.code);
  const password = v.password(body.password);
  const user = await users().findByEmail(email, { withPassword: true });
  if (!user) throw AppError.badRequest('That code is not correct');
  const codes = await checkCode(user, 'reset', code);
  // Receiving the code proves the person owns the inbox, so the email counts as verified too.
  await users().update(user._id, { passwordHash: await bcrypt.hash(password, 10), codes, emailVerified: true });
  return { message: 'Password updated - you can sign in now.' };
}

/** Order confirmation email - best effort, never blocks or fails a checkout. */
const STORE_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${config.port || 5050}`).replace(/\/$/, '');
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `$${Number(n || 0).toFixed(2)}`;
const day = (d) => new Date(d).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const optText = (l) => (l.options && Object.keys(l.options).length ? ` (${Object.values(l.options).join(', ')})` : '');

/** Shared order email: heading, message, the items table and totals, and a button to the order page. */
function orderEmail(user, order, { heading, lead, extraText = '', extraHtml = '' }) {
  const link = `${STORE_URL}/order.html?id=${order._id}`;
  const a = order.shippingAddress || {};
  const ship = `${a.fullName || ''}, ${a.street || ''}${a.unit ? ` ${a.unit}` : ''}, ${a.city || ''} ${a.province || ''} ${a.postalCode || ''}`;
  const lines = order.items.map((l) => `  ${l.quantity} x ${l.name}${optText(l)} - ${money(l.lineTotal)}`).join('\n');
  const text = `Hi ${user.firstName},\n\n${lead.charAt(0).toUpperCase()}${lead.slice(1)}\n${extraText ? `\n${extraText}\n` : ''}\nOrder ${order.orderNumber} - placed ${day(order.createdAt)}\n${lines}\n\nSubtotal ${money(order.subtotal)}\nShipping ${order.shippingCost ? money(order.shippingCost) : 'Free'}\nTax ${money(order.tax)}\nTotal ${money(order.total)}\n\nShipping to: ${ship}\nPaid with: ${order.payment?.brand || 'Card'} ending ${order.payment?.last4 || '----'}\n\nView your order: ${link}\n\n- Stack@York`;
  const rows = order.items.map((l) => `<tr><td style="padding:8px 0;border-bottom:1px solid #e6e6dc">${l.quantity} &times; ${esc(l.name)}<br><span style="color:#777;font-size:13px">${esc(Object.values(l.options || {}).join(' · '))}</span></td><td style="padding:8px 0;border-bottom:1px solid #e6e6dc;text-align:right">${money(l.lineTotal)}</td></tr>`).join('');
  const tot = (k, v, b) => `<tr><td style="padding:3px 0;${b ? 'font-weight:bold' : 'color:#555'}">${k}</td><td style="padding:3px 0;text-align:right;${b ? 'font-weight:bold' : ''}">${v}</td></tr>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;color:#1d1d1b">
  <p style="font-family:Georgia,serif;font-size:22px;margin:0 0 18px"><b>Stack@York</b></p>
  <h2 style="font-family:Georgia,serif;font-weight:500;margin:0 0 8px">${esc(heading)}</h2>
  <p>Hi ${esc(user.firstName)}, ${esc(lead)}</p>${extraHtml}
  <div style="background:#f6f6ef;border-radius:12px;padding:16px 18px;margin:16px 0">
    <p style="margin:0 0 8px"><b>Order ${esc(order.orderNumber)}</b><br><span style="color:#777;font-size:13px">Placed ${day(order.createdAt)}</span></p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">${rows}</table>
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:8px">${tot('Subtotal', money(order.subtotal))}${tot('Shipping', order.shippingCost ? money(order.shippingCost) : 'Free')}${tot('Tax', money(order.tax))}${tot('Total', money(order.total), true)}</table>
  </div>
  <p style="font-size:14px"><b>Shipping to</b><br>${esc(ship)}<br><b>Paid with</b> ${esc(order.payment?.brand || 'Card')} ending ${esc(order.payment?.last4 || '----')}</p>
  <p><a href="${link}" style="background:#4f5a2e;color:#fff;text-decoration:none;padding:12px 20px;border-radius:999px;display:inline-block">View your order</a></p>
  <p style="color:#777;font-size:12px">Questions? Reply to this email or use the chat on our store.</p></div>`;
  return { text, html };
}

async function sendMail(to, subject, body, what) {
  try {
    await MailerFactory.get().send({ to, subject, ...body });
  } catch (err) {
    console.error(`[mail] ${what} failed:`, err.message);
  }
}

async function sendOrderConfirmation(user, order) {
  const lc = order.lifecycle;
  const extra = lc ? `It ships by ${day(lc.shipsBy)} and should arrive by ${day(lc.deliveredBy)}. Changed your mind? You can cancel it from your order page until ${day(lc.cancelBy)}.` : '';
  const body = orderEmail(user, order, {
    heading: 'Thanks for your order!',
    lead: 'your order is confirmed and your payment was approved.',
    extraText: extra,
    extraHtml: extra ? `<p style="font-size:14px">${esc(extra)}</p>` : '',
  });
  await sendMail(user.email, `Order confirmed: ${order.orderNumber}`, body, 'order confirmation');
}

/** Emails for cancellations, return requests and refunds. */
async function sendOrderUpdate(user, order, kind) {
  const c = order.cancellation || {};
  const r = order.returnRequest || {};
  const card = `${order.payment?.brand || 'card'} ending ${order.payment?.last4 || '----'}`;
  const variants = {
    cancelled: {
      subject: `Order cancelled: ${order.orderNumber}`,
      heading: 'Your order has been cancelled',
      lead: `we've cancelled order ${order.orderNumber} as you asked (reason: ${c.reason}).`,
      extra: `A full refund of ${money(c.refund ?? order.total)} has been issued to your ${card}. It can take 3-5 business days to appear.`,
    },
    return_requested: {
      subject: `Return started: ${order.orderNumber} (${r.rma})`,
      heading: 'Your return has started',
      lead: `we've received your return request for order ${order.orderNumber} (reason: ${r.reason}).`,
      extra: `Your return number is ${r.rma}. Pack the items with all accessories, write ${r.rma} on the box and drop it at any Canada Post location within 14 days - return shipping is free. We'll refund ${money(r.refund ?? order.total)} to your ${card} as soon as the items arrive.`,
    },
    refunded: {
      subject: `Refund issued: ${order.orderNumber}`,
      heading: 'Your return is complete',
      lead: `we received the items from order ${order.orderNumber} (${r.rma}).`,
      extra: `A refund of ${money(r.refund ?? order.total)} has been issued to your ${card}. It can take 3-5 business days to appear.`,
    },
  };
  const m = variants[kind];
  if (!m) return;
  const body = orderEmail(user, order, { heading: m.heading, lead: m.lead, extraText: m.extra, extraHtml: `<p style="background:#eceedf;border-radius:10px;padding:12px 14px;font-size:14px">${esc(m.extra)}</p>` });
  await sendMail(user.email, m.subject, body, kind);
}

module.exports = { sendVerification, verifyEmail, forgotPassword, resetPassword, sendOrderConfirmation, sendOrderUpdate, issueCode };
