/**
 * Store helper chatbot (bonus feature). Rule-based: answers common questions
 * about shipping, returns, payment and accounts, and searches the live catalog
 * for product questions ("do you have airpods?", "laptops under 1000").
 */
const DAOFactory = require('../dao/DAOFactory');
const v = require('../utils/validators');
const { FREE_SHIPPING_OVER, SHIPPING_FEE } = require('./orderService');

const SUGGEST = ['Laptops under $1000', 'Track my order', 'Shipping', 'Returns', 'End chat'];

const END = /^\s*(end( chat)?|stop|bye|good ?bye|quit|exit|close|done|no thanks?|that'?s all|thanks?( you)?( so much)?|thx|ty)\s*[.!]*\s*$/i;
const ORDER_WORDS = /\b(order|track|tracking|where('| i)?s my|status|delivery status|shipped)\b/i;
const ORDER_NO = /\bSY-\d{8}-[0-9A-F]{4}\b/i;
const LONG_NUMBER = /\b\d{6,}\b/;

const fmtDate = (d) => new Date(d).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' });
const money = (n) => `$${Number(n).toFixed(2)}`;

/** Order questions: look the order up when the customer is signed in. */
async function orderReply(message, user) {
  const asked = message.match(ORDER_NO)?.[0]?.toUpperCase();
  if (!user) {
    return asked
      ? `To keep orders private I can only look up ${asked} for its owner. Please sign in, then ask me again - or see it under Account > Orders.`
      : 'Sign in and I can tell you the status of your orders. Order numbers look like SY-20261204-4F2A and are in your confirmation email.';
  }
  const orders = await DAOFactory.get('order').findByUser(user._id, { status: 'paid' });
  if (asked) {
    const o = orders.find((x) => x.orderNumber === asked);
    if (!o) return `I couldn't find order ${asked} on your account. Check the number in your confirmation email, or see Account > Orders.`;
    return `Order ${o.orderNumber} (placed ${fmtDate(o.createdAt)}, ${money(o.total)}) is confirmed and being prepared. It ships within 1-2 business days to ${o.shippingAddress?.city || 'your address'}.`;
  }
  if (LONG_NUMBER.test(message)) {
    const last = orders[0];
    return `That doesn't look like one of our order numbers - ours look like SY-20261204-4F2A.${last ? ` Your latest order is ${last.orderNumber} from ${fmtDate(last.createdAt)} (${money(last.total)}).` : ''}`;
  }
  if (!orders.length) return 'You have no orders yet. When you check out, your order and its status will show up here and under Account > Orders.';
  const last = orders[0];
  return `Your latest order is ${last.orderNumber}, placed ${fmtDate(last.createdAt)} for ${money(last.total)} - it's confirmed and ships within 1-2 business days. You have ${orders.length} order${orders.length === 1 ? '' : 's'} in total (Account > Orders).`;
}

const FAQ = [
  [/ship|deliver/i, `Shipping is free on orders over $${FREE_SHIPPING_OVER}. Below that it's a flat $${SHIPPING_FEE}. We ship anywhere in Canada.`],
  [/return|refund|exchange/i, 'You can return unopened items within 30 days for a full refund. Contact us with your order number.'],
  [/tax|hst|gst|qst/i, 'Tax is based on the province you ship to, e.g. 13% HST in Ontario and 14.975% GST+QST in Quebec.'],
  [/pay|card|credit|visa|mastercard/i, 'We accept Visa, Mastercard, Amex and Discover. You can save a card to your profile - we only keep the last 4 digits.'],
  [/account|sign ?up|register|password|log ?in/i, 'Create an account from "Register" at the top. Your cart is kept when you sign in, and you can see your purchase history under your account.'],
  [/hour|open|contact|phone|email|help/i, 'Our online store is open 24/7. For help, email support@stackyork.example or use this chat.'],
  [/^(hi|hello|hey|yo)\b/i, 'Hi! I can help you find products or answer questions about shipping, returns and payment.'],
];

const CATEGORY_WORDS = {
  Phones: /phone|iphone|pixel|galaxy s|galaxy a/i,
  Laptops: /laptop|notebook|macbook|thinkpad|xps/i,
  Tablets: /tablet|ipad|tab /i,
  Audio: /headphone|earbud|airpod|speaker|audio/i,
  Wearables: /watch|wearable|fitness/i,
  Accessories: /mouse|keyboard|charger|accessor/i,
};

const STOP = /\b(do|you|have|any|the|a|an|i|want|need|looking|for|show|me|some|please|is|are|there|in|stock|under|below|less|than|cheap|cheapest|best|what|which|price|of|buy|to|get)\b/gi;

async function reply(body = {}, user = undefined) {
  const message = v.str(body.message, 'Message', { max: 300 });
  const name = user?.firstName ? `, ${user.firstName}` : '';

  if (END.test(message)) {
    return { reply: `Thanks for chatting${name}! This conversation is closed - tap "Start a new chat" any time you need help.`, products: [], end: true };
  }
  if (ORDER_NO.test(message) || ORDER_WORDS.test(message) || /^\s*\d{6,}\s*$/.test(message)) {
    return { reply: await orderReply(message, user), products: [], suggestions: ['Shipping', 'Returns', 'End chat'] };
  }

  const budget = message.match(/(?:under|below|less than|<)\s*\$?\s*(\d{2,5})/i);
  const category = Object.entries(CATEGORY_WORDS).find(([, re]) => re.test(message))?.[0];
  const keywords = message.replace(/\$?\d+/g, ' ').replace(STOP, ' ').replace(/[^\w\s-]/g, ' ').trim().split(/\s+/).filter((w) => w.length > 2);

  const faq = FAQ.find(([re]) => re.test(message));
  if (faq && !category && !budget) return { reply: faq[1], products: [], suggestions: SUGGEST };

  const items = DAOFactory.get('item');
  const filters = { inStock: true, sort: budget ? 'price-desc' : 'popular', limit: 3 };
  if (budget) filters.maxPrice = Number(budget[1]);
  let found = { items: [] };
  if (category) found = await items.search({ ...filters, category });
  if (!found.items.length && keywords.length) {
    for (const k of keywords) {
      found = await items.search({ ...filters, q: k });
      if (found.items.length) break;
    }
  }

  if (found.items.length) {
    const products = found.items.map((i) => ({ _id: i._id, name: i.name, price: i.price, quantity: i.quantity }));
    const what = category ? category.toLowerCase() : 'matches';
    return { reply: `Here are some ${what}${budget ? ` under $${budget[1]}` : ''} we have in stock:`, products, suggestions: ['Shipping', 'Track my order', 'End chat'] };
  }
  if (faq) return { reply: faq[1], products: [], suggestions: SUGGEST };
  if (category || budget) return { reply: 'Sorry, nothing in stock matches that right now. Try a higher budget or another category.', products: [], suggestions: SUGGEST };
  return {
    reply: `I'm not sure I understood that${name}. I can find products (e.g. "laptops under 1000"), track your orders and answer questions about shipping, returns, payment and accounts.`,
    products: [],
    suggestions: SUGGEST,
  };
}

module.exports = { reply };
