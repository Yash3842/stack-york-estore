/**
 * Store helper chatbot (bonus feature). Rule-based: answers common questions
 * about shipping, returns, payment and accounts, and searches the live catalog
 * for product questions ("do you have airpods?", "laptops under 1000").
 */
const DAOFactory = require('../dao/DAOFactory');
const v = require('../utils/validators');
const { FREE_SHIPPING_OVER, SHIPPING_FEE } = require('./orderService');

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

async function reply(body = {}) {
  const message = v.str(body.message, 'Message', { max: 300 });

  const budget = message.match(/(?:under|below|less than|<)\s*\$?\s*(\d{2,5})/i);
  const category = Object.entries(CATEGORY_WORDS).find(([, re]) => re.test(message))?.[0];
  const keywords = message.replace(/\$?\d+/g, ' ').replace(STOP, ' ').replace(/[^\w\s-]/g, ' ').trim().split(/\s+/).filter((w) => w.length > 2);

  const faq = FAQ.find(([re]) => re.test(message));
  if (faq && !category && !budget) return { reply: faq[1], products: [] };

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
    return { reply: `Here are some ${what}${budget ? ` under $${budget[1]}` : ''} we have in stock:`, products };
  }
  if (faq) return { reply: faq[1], products: [] };
  if (category || budget) return { reply: 'Sorry, nothing in stock matches that right now. Try a higher budget or another category.', products: [] };
  return {
    reply: 'I can help with product searches (e.g. "laptops under 1000"), shipping, returns, payment and accounts. What are you looking for?',
    products: [],
  };
}

module.exports = { reply };
