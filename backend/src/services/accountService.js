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
async function sendOrderConfirmation(user, order) {
  const lines = order.items.map((l) => {
    const extra = l.options && Object.keys(l.options).length ? ` (${Object.values(l.options).join(', ')})` : '';
    return `  ${l.quantity} x ${l.name}${extra} - $${l.lineTotal.toFixed(2)}`;
  }).join('\n');
  const text = `Hi ${user.firstName},\n\nThanks for your order ${order.orderNumber}.\n\n${lines}\n\nSubtotal $${order.subtotal.toFixed(2)}\nShipping $${order.shippingCost.toFixed(2)}\nTax $${order.tax.toFixed(2)}\nTotal $${order.total.toFixed(2)}\n\nShipping to: ${order.shippingAddress.fullName}, ${order.shippingAddress.street}${order.shippingAddress.unit ? ` ${order.shippingAddress.unit}` : ''}, ${order.shippingAddress.city} ${order.shippingAddress.province} ${order.shippingAddress.postalCode}\n\n- Stack@York`;
  try {
    await MailerFactory.get().send({ to: user.email, subject: `Order confirmed: ${order.orderNumber}`, text });
  } catch (err) {
    console.error('[mail] order confirmation failed:', err.message);
  }
}

module.exports = { sendVerification, verifyEmail, forgotPassword, resetPassword, sendOrderConfirmation, issueCode };
