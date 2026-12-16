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

/** Emails go out in the language the customer chose on the site (user.language). */
const langOf = (user) => (user?.language === 'fr' ? 'fr' : 'en');
const CODE_TEXT = {
  en: {
    yourCode: 'Your code', expires: 'It expires in 15 minutes. If you did not ask for this, you can ignore this email.',
    verifyTitle: 'Verify your email', verifyLead: (n) => `Hi ${n}, enter this code on Stack@York to verify your email address.`, verifySubject: 'Your Stack@York verification code',
    resetTitle: 'Reset your password', resetLead: (n) => `Hi ${n}, use this code to choose a new Stack@York password.`, resetSubject: 'Your Stack@York password reset code',
  },
  fr: {
    yourCode: 'Votre code', expires: 'Il expire dans 15 minutes. Si vous n’avez rien demandé, ignorez ce courriel.',
    verifyTitle: 'Vérifiez votre courriel', verifyLead: (n) => `Bonjour ${n}, entrez ce code sur Stack@York pour vérifier votre adresse courriel.`, verifySubject: 'Votre code de vérification Stack@York',
    resetTitle: 'Réinitialisez votre mot de passe', resetLead: (n) => `Bonjour ${n}, utilisez ce code pour choisir un nouveau mot de passe Stack@York.`, resetSubject: 'Votre code de réinitialisation Stack@York',
  },
};

function emailBody(title, lead, code, lang = 'en') {
  const L = CODE_TEXT[lang];
  const text = `${lead}\n\n${L.yourCode}: ${code}\n\n${L.expires}\n\n- Stack@York`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px"><h2 style="font-family:Georgia,serif;font-weight:500">${title}</h2><p>${lead}</p><p style="font-size:30px;letter-spacing:6px;font-weight:bold;background:#eceedf;padding:14px 18px;border-radius:12px;display:inline-block">${code}</p><p style="color:#777">${L.expires}</p><p>- Stack@York</p></div>`;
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
  const lang = langOf(user);
  const L = CODE_TEXT[lang];
  const msg = purpose === 'verify'
    ? emailBody(L.verifyTitle, L.verifyLead(user.firstName), code, lang)
    : emailBody(L.resetTitle, L.resetLead(user.firstName), code, lang);
  await MailerFactory.get().send({ to: user.email, subject: purpose === 'verify' ? L.verifySubject : L.resetSubject, ...msg });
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
const LOC = { en: 'en-CA', fr: 'fr-CA' };
const money = (n, lang = 'en') => new Intl.NumberFormat(LOC[lang], { style: 'currency', currency: 'CAD' }).format(Number(n) || 0);
const day = (d, lang = 'en') => new Date(d).toLocaleDateString(LOC[lang], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const optText = (l) => (l.options && Object.keys(l.options).length ? ` (${Object.values(l.options).join(', ')})` : '');

const ORDER_TEXT = {
  en: {
    hi: (n) => `Hi ${n},`, order: 'Order', placed: 'placed', placedOn: 'Placed', subtotal: 'Subtotal', shipping: 'Shipping', free: 'Free', tax: 'Tax', total: 'Total',
    shipTo: 'Shipping to', paidWith: 'Paid with', ending: 'ending', card: 'Card', view: 'View your order', help: 'Questions? Reply to this email or use the chat on our store.',
    confirmed: { subject: (no) => `Order confirmed: ${no}`, heading: 'Thanks for your order!', lead: 'your order is confirmed and your payment was approved.' },
    eta: (ship, arrive, cancel) => `It ships by ${ship} and should arrive by ${arrive}. Changed your mind? You can cancel it from your order page until ${cancel}.`,
    cancelled: { subject: (no) => `Order cancelled: ${no}`, heading: 'Your order has been cancelled', lead: (no, r) => `we've cancelled order ${no} as you asked (reason: ${r}).`, extra: (m, c) => `A full refund of ${m} has been issued to your ${c}. It can take 3-5 business days to appear.` },
    return_requested: { subject: (no, rma) => `Return started: ${no} (${rma})`, heading: 'Your return has started', lead: (no, r) => `we've received your return request for order ${no} (reason: ${r}).`, extra: (m, c, rma) => `Your return number is ${rma}. Pack the items with all accessories, write ${rma} on the box and drop it at any Canada Post location within 14 days - return shipping is free. We'll refund ${m} to your ${c} as soon as the items arrive.` },
    refunded: { subject: (no) => `Refund issued: ${no}`, heading: 'Your return is complete', lead: (no, r, rma) => `we received the items from order ${no} (${rma}).`, extra: (m, c) => `A refund of ${m} has been issued to your ${c}. It can take 3-5 business days to appear.` },
  },
  fr: {
    hi: (n) => `Bonjour ${n},`, order: 'Commande', placed: 'passée le', placedOn: 'Passée le', subtotal: 'Sous-total', shipping: 'Livraison', free: 'Gratuite', tax: 'Taxes', total: 'Total',
    shipTo: 'Livraison à', paidWith: 'Payé avec', ending: 'se terminant par', card: 'Carte', view: 'Voir votre commande', help: 'Des questions? Répondez à ce courriel ou utilisez le clavardage de notre boutique.',
    confirmed: { subject: (no) => `Commande confirmée : ${no}`, heading: 'Merci pour votre commande!', lead: 'votre commande est confirmée et votre paiement a été approuvé.' },
    eta: (ship, arrive, cancel) => `Elle sera expédiée d’ici le ${ship} et devrait arriver d’ici le ${arrive}. Vous avez changé d’avis? Vous pouvez l’annuler depuis la page de votre commande jusqu’au ${cancel}.`,
    cancelled: { subject: (no) => `Commande annulée : ${no}`, heading: 'Votre commande a été annulée', lead: (no, r) => `nous avons annulé la commande ${no} comme demandé (raison : ${r}).`, extra: (m, c) => `Un remboursement complet de ${m} a été émis sur votre ${c}. Il peut prendre de 3 à 5 jours ouvrables pour apparaître.` },
    return_requested: { subject: (no, rma) => `Retour amorcé : ${no} (${rma})`, heading: 'Votre retour est amorcé', lead: (no, r) => `nous avons reçu votre demande de retour pour la commande ${no} (raison : ${r}).`, extra: (m, c, rma) => `Votre numéro de retour est ${rma}. Emballez les articles avec tous leurs accessoires, inscrivez ${rma} sur la boîte et déposez-la dans un bureau de Postes Canada d’ici 14 jours - le retour est gratuit. Nous rembourserons ${m} sur votre ${c} dès la réception des articles.` },
    refunded: { subject: (no) => `Remboursement émis : ${no}`, heading: 'Votre retour est terminé', lead: (no, r, rma) => `nous avons reçu les articles de la commande ${no} (${rma}).`, extra: (m, c) => `Un remboursement de ${m} a été émis sur votre ${c}. Il peut prendre de 3 à 5 jours ouvrables pour apparaître.` },
  },
};
// Reasons are stored in English (they are a fixed list); French emails show them in French.
const REASONS_FR = {
  'Ordered by mistake': 'commandé par erreur', 'Found a better price elsewhere': 'meilleur prix trouvé ailleurs', 'Delivery will take too long': 'la livraison prendra trop de temps',
  'Need to change the shipping address': 'changement d’adresse de livraison', 'Need to change the payment method': 'changement de mode de paiement',
  'Want a different colour or storage option': 'autre couleur ou capacité souhaitée', 'No longer needed': 'je n’en ai plus besoin', Other: 'autre',
  'No longer needed / changed my mind': 'je n’en ai plus besoin / j’ai changé d’avis', 'Item arrived damaged': 'article arrivé endommagé',
  'Item is defective or does not work': 'article défectueux', 'Wrong item was sent': 'mauvais article reçu', 'Item does not match the description': 'article non conforme à la description',
  'Missing parts or accessories': 'pièces ou accessoires manquants',
};
const reasonIn = (r, lang) => (lang === 'fr' ? REASONS_FR[r] || r : r);

/** Shared order email: heading, message, the items table and totals, and a button to the order page. */
function orderEmail(user, order, { heading, lead, extraText = '', extraHtml = '' }, lang = 'en') {
  const L = ORDER_TEXT[lang];
  const link = `${STORE_URL}/order.html?id=${order._id}`;
  const a = order.shippingAddress || {};
  const ship = `${a.fullName || ''}, ${a.street || ''}${a.unit ? ` ${a.unit}` : ''}, ${a.city || ''} ${a.province || ''} ${a.postalCode || ''}`;
  const card = `${order.payment?.brand || L.card} ${L.ending} ${order.payment?.last4 || '----'}`;
  const lines = order.items.map((l) => `  ${l.quantity} x ${l.name}${optText(l)} - ${money(l.lineTotal, lang)}`).join('\n');
  const text = `${L.hi(user.firstName)}\n\n${lead.charAt(0).toUpperCase()}${lead.slice(1)}\n${extraText ? `\n${extraText}\n` : ''}\n${L.order} ${order.orderNumber} - ${L.placed} ${day(order.createdAt, lang)}\n${lines}\n\n${L.subtotal} ${money(order.subtotal, lang)}\n${L.shipping} ${order.shippingCost ? money(order.shippingCost, lang) : L.free}\n${L.tax} ${money(order.tax, lang)}\n${L.total} ${money(order.total, lang)}\n\n${L.shipTo}: ${ship}\n${L.paidWith}: ${card}\n\n${L.view}: ${link}\n\n- Stack@York`;
  const rows = order.items.map((l) => `<tr><td style="padding:8px 0;border-bottom:1px solid #e6e6dc">${l.quantity} &times; ${esc(l.name)}<br><span style="color:#777;font-size:13px">${esc(Object.values(l.options || {}).join(' · '))}</span></td><td style="padding:8px 0;border-bottom:1px solid #e6e6dc;text-align:right">${money(l.lineTotal, lang)}</td></tr>`).join('');
  const tot = (k, v, b) => `<tr><td style="padding:3px 0;${b ? 'font-weight:bold' : 'color:#555'}">${k}</td><td style="padding:3px 0;text-align:right;${b ? 'font-weight:bold' : ''}">${v}</td></tr>`;
  const html = `<div lang="${lang === 'fr' ? 'fr-CA' : 'en-CA'}" style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;color:#1d1d1b">
  <p style="font-family:Georgia,serif;font-size:22px;margin:0 0 18px"><b>Stack@York</b></p>
  <h2 style="font-family:Georgia,serif;font-weight:500;margin:0 0 8px">${esc(heading)}</h2>
  <p>${esc(L.hi(user.firstName))} ${esc(lead)}</p>${extraHtml}
  <div style="background:#f6f6ef;border-radius:12px;padding:16px 18px;margin:16px 0">
    <p style="margin:0 0 8px"><b>${L.order} ${esc(order.orderNumber)}</b><br><span style="color:#777;font-size:13px">${L.placedOn} ${day(order.createdAt, lang)}</span></p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">${rows}</table>
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:8px">${tot(L.subtotal, money(order.subtotal, lang))}${tot(L.shipping, order.shippingCost ? money(order.shippingCost, lang) : L.free)}${tot(L.tax, money(order.tax, lang))}${tot(L.total, money(order.total, lang), true)}</table>
  </div>
  <p style="font-size:14px"><b>${L.shipTo}</b><br>${esc(ship)}<br><b>${L.paidWith}</b> ${esc(card)}</p>
  <p><a href="${link}" style="background:#4f5a2e;color:#fff;text-decoration:none;padding:12px 20px;border-radius:999px;display:inline-block">${L.view}</a></p>
  <p style="color:#777;font-size:12px">${L.help}</p></div>`;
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
  const lang = langOf(user);
  const L = ORDER_TEXT[lang];
  const lc = order.lifecycle;
  const extra = lc ? L.eta(day(lc.shipsBy, lang), day(lc.deliveredBy, lang), day(lc.cancelBy, lang)) : '';
  const body = orderEmail(user, order, {
    heading: L.confirmed.heading,
    lead: L.confirmed.lead,
    extraText: extra,
    extraHtml: extra ? `<p style="font-size:14px">${esc(extra)}</p>` : '',
  }, lang);
  await sendMail(user.email, L.confirmed.subject(order.orderNumber), body, 'order confirmation');
}

/** Emails for cancellations, return requests and refunds. */
async function sendOrderUpdate(user, order, kind) {
  const lang = langOf(user);
  const L = ORDER_TEXT[lang];
  const m = L[kind];
  if (!m || kind === 'confirmed') return;
  const c = order.cancellation || {};
  const r = order.returnRequest || {};
  const card = `${order.payment?.brand || L.card} ${L.ending} ${order.payment?.last4 || '----'}`;
  const reason = reasonIn(kind === 'cancelled' ? c.reason : r.reason, lang);
  const amount = money((kind === 'cancelled' ? c.refund : r.refund) ?? order.total, lang);
  const extra = m.extra(amount, card, r.rma);
  const body = orderEmail(user, order, {
    heading: m.heading,
    lead: m.lead(order.orderNumber, reason, r.rma),
    extraText: extra,
    extraHtml: `<p style="background:#eceedf;border-radius:10px;padding:12px 14px;font-size:14px">${esc(extra)}</p>`,
  }, lang);
  await sendMail(user.email, m.subject(order.orderNumber, r.rma), body, kind);
}

module.exports = { sendVerification, verifyEmail, forgotPassword, resetPassword, sendOrderConfirmation, sendOrderUpdate, issueCode };
