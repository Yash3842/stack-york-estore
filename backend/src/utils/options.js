/**
 * Product options (colour, storage, size ...).
 *
 * An item may have option groups:
 *   options: [
 *     { name: 'Colour',  values: [{ label: 'Black', hex: '#1d1d1f', imageUrl: '...' }, ...] },
 *     { name: 'Storage', values: [{ label: '128 GB' }, { label: '256 GB', priceDelta: 150 }] },
 *   ]
 * A customer's choice is a plain object { Colour: 'Black', Storage: '256 GB' }.
 * The unit price is the item price plus the price deltas of the chosen values.
 * Stock is tracked per product (all options share it).
 *
 * A cart line is identified by a key: the item id, then each chosen value in
 * group order, e.g. "66b...e1|Colour=Black|Storage=256 GB".
 */
const AppError = require('./AppError');
const { round2 } = require('./tax');

const groupsOf = (item) => (Array.isArray(item?.options) ? item.options.filter((g) => g && Array.isArray(g.values) && g.values.length) : []);

/**
 * Checks a raw choice against the item's option groups.
 * A missing group defaults to its first value; an unknown group or value is a 400.
 * Returns { options, priceDelta, unitPrice, imageUrl }.
 */
function resolve(item, raw) {
  const groups = groupsOf(item);
  if (raw !== undefined && raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) {
    throw AppError.badRequest('options must be an object like { "Colour": "Black" }');
  }
  const chosen = raw || {};
  for (const name of Object.keys(chosen)) {
    if (!groups.some((g) => g.name === name)) throw AppError.badRequest(`${item.name} has no "${String(name).slice(0, 40)}" option`);
  }
  const options = {};
  let priceDelta = 0;
  let imageUrl = item.imageUrl;
  for (const g of groups) {
    const wanted = chosen[g.name];
    let value = g.values[0];
    if (wanted !== undefined && wanted !== null && wanted !== '') {
      value = g.values.find((x) => x.label === String(wanted));
      if (!value) throw AppError.badRequest(`"${String(wanted).slice(0, 40)}" is not an available ${g.name.toLowerCase()} for ${item.name}`);
    }
    options[g.name] = value.label;
    priceDelta += Number(value.priceDelta) || 0;
    if (value.imageUrl) imageUrl = value.imageUrl;
  }
  return { options, priceDelta: round2(priceDelta), unitPrice: round2(item.price + priceDelta), imageUrl };
}

function lineKey(itemId, options = {}) {
  const parts = Object.entries(options).map(([k, val]) => `${k}=${val}`);
  return [itemId, ...parts].join('|');
}

/** Splits a line key back into { itemId, options }. A plain item id has no options. */
function parseKey(key) {
  const [itemId, ...parts] = String(key || '').split('|');
  const options = {};
  for (const p of parts) {
    const i = p.indexOf('=');
    if (i > 0) options[p.slice(0, i)] = p.slice(i + 1);
  }
  return { itemId, options };
}

/** "Black · 256 GB" for display; empty when the line has no options. */
function describe(options = {}) {
  return Object.values(options).join(' · ');
}

module.exports = { resolve, lineKey, parseKey, describe, groupsOf };
