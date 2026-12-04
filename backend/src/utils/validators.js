/**
 * Input validation helpers. Every endpoint funnels user input through these
 * so bad input always produces a clear 400 message instead of a crash.
 */
const AppError = require('./AppError');

const PROVINCES = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const POSTAL_RE = /^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/;
const PHONE_CHARS_RE = /^[0-9+()\-.\s]{10,20}$/;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function str(value, field, { required = true, min = 1, max = 200 } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw AppError.badRequest(`${field} is required`);
    return undefined;
  }
  if (typeof value !== 'string') throw AppError.badRequest(`${field} must be text`);
  const v = value.trim();
  if (v.length < min) throw AppError.badRequest(`${field} is required`);
  if (v.length > max) throw AppError.badRequest(`${field} must be at most ${max} characters`);
  return v;
}

function email(value) {
  const v = str(value, 'Email', { max: 120 }).toLowerCase();
  if (!EMAIL_RE.test(v)) throw AppError.badRequest('Please enter a valid email address');
  return v;
}

function password(value) {
  if (typeof value !== 'string' || value.length < 8 || !/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    throw AppError.badRequest('Password must be at least 8 characters and contain a letter and a number');
  }
  if (value.length > 100) throw AppError.badRequest('Password is too long');
  return value;
}

function int(value, field, { min = -Infinity, max = Infinity, required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw AppError.badRequest(`${field} is required`);
    return undefined;
  }
  const n = Number(value);
  if (!Number.isInteger(n)) throw AppError.badRequest(`${field} must be a whole number`);
  if (n < min || n > max) throw AppError.badRequest(`${field} must be between ${min} and ${max}`);
  return n;
}

function money(value, field, { required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw AppError.badRequest(`${field} is required`);
    return undefined;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw AppError.badRequest(`${field} must be a valid amount`);
  return Math.round(n * 100) / 100;
}

function address(value, field = 'Address', { required = true } = {}) {
  if (value === undefined || value === null) {
    if (required) throw AppError.badRequest(`${field} is required`);
    return undefined;
  }
  if (!isPlainObject(value)) throw AppError.badRequest(`${field} must be an object`);
  const province = str(value.province, `${field}: province`, { max: 2 }).toUpperCase();
  if (!PROVINCES.includes(province)) throw AppError.badRequest(`${field}: province must be a Canadian province code like ON or QC`);
  const postalCode = str(value.postalCode, `${field}: postal code`, { max: 7 }).toUpperCase().replace(/[\s-]/g, '');
  if (!POSTAL_RE.test(postalCode)) throw AppError.badRequest(`${field}: postal code must look like M3J 1P3`);
  const phone = phoneNumber(value.phone, `${field}: phone`);
  return {
    fullName: str(value.fullName, `${field}: full name`, { max: 80 }),
    street: str(value.street, `${field}: street`, { max: 120 }),
    unit: str(value.unit, `${field}: apt/unit`, { required: false, max: 20 }) || '',
    city: str(value.city, `${field}: city`, { max: 60 }),
    province,
    postalCode: `${postalCode.slice(0, 3)} ${postalCode.slice(3)}`,
    phone,
    country: 'Canada',
  };
}

/** A 10-digit North American phone number, returned as 416-555-0100. */
function phoneNumber(value, field = 'Phone') {
  const raw = str(value, field, { max: 20 });
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  if (!PHONE_CHARS_RE.test(raw) || digits.length !== 10) throw AppError.badRequest(`${field} must be a 10-digit number like 416-555-0100`);
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/** Luhn checksum - the same check real card forms use to catch typos. */
function luhn(num) {
  let sum = 0;
  let dbl = false;
  for (let i = num.length - 1; i >= 0; i -= 1) {
    let d = Number(num[i]);
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

function cardBrand(num) {
  if (/^4/.test(num)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(num)) return 'Mastercard';
  if (/^3[47]/.test(num)) return 'Amex';
  if (/^6(011|5)/.test(num)) return 'Discover';
  return 'Card';
}

/**
 * Validates a full card. Returns { cardholderName, number, expiryMonth, expiryYear, cvv? }.
 * The raw number is only ever passed to the payment service; it is never stored.
 */
function card(value, { requireCvv = false, field = 'Card' } = {}) {
  if (!isPlainObject(value)) throw AppError.badRequest(`${field} details are required`);
  const number = String(value.number ?? '').replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(number) || !luhn(number)) throw AppError.badRequest(`${field} number is not valid`);
  const expiryMonth = int(value.expiryMonth, `${field} expiry month`, { min: 1, max: 12 });
  const expiryYear = int(value.expiryYear, `${field} expiry year`, { min: 2000, max: 2100 });
  const now = new Date();
  if (expiryYear < now.getFullYear() || (expiryYear === now.getFullYear() && expiryMonth < now.getMonth() + 1)) {
    throw AppError.badRequest(`${field} has expired`);
  }
  const out = {
    cardholderName: str(value.cardholderName, 'Cardholder name', { max: 80 }),
    number,
    expiryMonth,
    expiryYear,
  };
  if (requireCvv || value.cvv !== undefined) out.cvv = cvv(value.cvv);
  return out;
}

function cvv(value) {
  const v = String(value ?? '');
  if (!/^\d{3,4}$/.test(v)) throw AppError.badRequest('CVV must be 3 or 4 digits');
  return v;
}

/** What we keep on file: never the full number or the CVV. */
function maskCard(c) {
  return {
    cardholderName: c.cardholderName,
    brand: cardBrand(c.number),
    last4: c.number.slice(-4),
    expiryMonth: c.expiryMonth,
    expiryYear: c.expiryYear,
  };
}

function objectId(value, field = 'id') {
  if (typeof value !== 'string' || !OBJECT_ID_RE.test(value)) throw AppError.badRequest(`${field} is not a valid id`);
  return value;
}

function date(value, field) {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) {
    throw AppError.badRequest(`${field} must be a date like 2026-12-01`);
  }
  return value;
}

module.exports = {
  PROVINCES, isPlainObject, str, email, password, phoneNumber, int, money, address, card, cvv, maskCard, cardBrand, objectId, date, luhn,
};
