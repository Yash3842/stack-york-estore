/**
 * Mock payment gateway - a separate REST web service.
 *
 * POST /api/payment/authorize
 *   body: { amount, cardholderName, number, expiryMonth, expiryYear, cvv }
 *     or: { amount, savedCard: true, last4, brand, cvv }   (card kept on file by the store)
 *   200 { approved: true, authorizationId }
 *   402 { approved: false, message: "Credit Card Authorization Failed." }
 *   400 { approved: false, message: "<what is wrong>" }
 *
 * Rule (as allowed by the spec): every 3rd authorization request is denied.
 */
const crypto = require('crypto');
const express = require('express');

const PORT = Number(process.env.PORT) || 5001;
const DENY_EVERY = Number(process.env.DENY_EVERY) || 3;

let requestCount = 0;
const log = [];

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '20kb' }));

app.get('/api/payment/status', (_req, res) => {
  res.json({ status: 'ok', service: 'payment-service', requests: requestCount, denyEvery: DENY_EVERY });
});

function validate(body) {
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) return 'Amount must be a positive number';
  if (!/^\d{3,4}$/.test(String(body.cvv ?? ''))) return 'CVV must be 3 or 4 digits';
  if (body.savedCard) {
    if (!/^\d{4}$/.test(String(body.last4 ?? ''))) return 'Saved card reference is missing';
    return null;
  }
  const number = String(body.number ?? '').replace(/\D/g, '');
  if (number.length < 13 || number.length > 19) return 'Card number is not valid';
  const m = Number(body.expiryMonth);
  const y = Number(body.expiryYear);
  if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(y)) return 'Card expiry is not valid';
  return null;
}

app.post('/api/payment/authorize', (req, res) => {
  const body = req.body || {};
  const problem = validate(body);
  if (problem) return res.status(400).json({ approved: false, message: problem });

  requestCount += 1;
  const last4 = body.savedCard ? body.last4 : String(body.number).replace(/\D/g, '').slice(-4);
  const approved = requestCount % DENY_EVERY !== 0;
  const entry = { n: requestCount, amount: Number(body.amount), last4, approved, at: new Date().toISOString() };
  log.unshift(entry);
  log.length = Math.min(log.length, 100);
  console.log(`[payment] #${entry.n} $${entry.amount.toFixed(2)} card ****${last4} -> ${approved ? 'APPROVED' : 'DENIED'}`);

  if (!approved) return res.status(402).json({ approved: false, message: 'Credit Card Authorization Failed.' });
  return res.json({ approved: true, authorizationId: `AUTH-${crypto.randomBytes(5).toString('hex').toUpperCase()}` });
});

app.get('/api/payment/log', (_req, res) => res.json({ status: 'ok', log }));

app.use((err, _req, res, _next) => {
  const status = err.type === 'entity.parse.failed' ? 400 : 500;
  res.status(status).json({ approved: false, message: status === 400 ? 'Request body is not valid JSON' : 'Payment service error' });
});

if (require.main === module) {
  app.listen(PORT, (err) => {
    if (err) {
      console.error(`[payment] cannot listen on port ${PORT}: ${err.code || err.message}. Set PORT to a free port.`);
      process.exit(1);
    }
    console.log(`[payment] mock payment service on http://localhost:${PORT} (denies every ${DENY_EVERY}rd request)`);
  });
}

module.exports = app;
