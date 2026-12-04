/**
 * PaymentGatewayFactory - Factory pattern.
 *
 * Checkout only knows the interface  gateway.authorize(request) -> { approved, authorizationId?, message? }.
 * The factory picks the implementation from config.paymentMode:
 *   "http"  -> HttpPaymentGateway: calls the separate payment-service over REST
 *   "local" -> LocalPaymentGateway: same "deny every 3rd request" rule in-process
 * A real provider (e.g. Stripe) would just be one more class here.
 */
const crypto = require('crypto');
const config = require('../../config');
const AppError = require('../../utils/AppError');

class LocalPaymentGateway {
  constructor() { this.requests = 0; }

  async authorize() {
    this.requests += 1;
    if (this.requests % 3 === 0) return { approved: false, message: 'Credit Card Authorization Failed.' };
    return { approved: true, authorizationId: `AUTH-${crypto.randomBytes(5).toString('hex').toUpperCase()}` };
  }

  reset() { this.requests = 0; }
}

class HttpPaymentGateway {
  constructor(baseUrl) { this.baseUrl = baseUrl.replace(/\/$/, ''); }

  async authorize(request) {
    let res;
    try {
      res = await fetch(`${this.baseUrl}/api/payment/authorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(config.paymentTimeoutMs),
      });
    } catch {
      throw new AppError(503, 'The payment service is not reachable right now. Please try again in a moment.');
    }
    const body = await res.json().catch(() => ({}));
    if (res.status === 402 || body.approved === false) {
      return { approved: false, message: body.message || 'Credit Card Authorization Failed.' };
    }
    if (!res.ok) throw new AppError(502, body.message || 'The payment service returned an error');
    return { approved: true, authorizationId: body.authorizationId };
  }
}

class PaymentGatewayFactory {
  static #gateway = null;

  static create(mode = config.paymentMode) {
    if (mode === 'local') return new LocalPaymentGateway();
    if (mode === 'http') return new HttpPaymentGateway(config.paymentServiceUrl);
    throw new Error(`Unknown payment mode "${mode}"`);
  }

  /** Shared gateway for the app (so the 1-2-3 counter is shared too). */
  static get() {
    if (!PaymentGatewayFactory.#gateway) PaymentGatewayFactory.#gateway = PaymentGatewayFactory.create();
    return PaymentGatewayFactory.#gateway;
  }

  static set(gateway) { PaymentGatewayFactory.#gateway = gateway; }
}

module.exports = { PaymentGatewayFactory, LocalPaymentGateway, HttpPaymentGateway };
