const crypto = require('crypto');

/** Generates a 24-hex-character id with the same shape as a MongoDB ObjectId. */
function newId() {
  const ts = Math.floor(Date.now() / 1000).toString(16).padStart(8, '0');
  return ts + crypto.randomBytes(8).toString('hex');
}

/** Readable order numbers such as SY-20261204-4F2A. */
function orderNumber(date = new Date()) {
  const d = date.toISOString().slice(0, 10).replace(/-/g, '');
  return `SY-${d}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

module.exports = { newId, orderNumber };
