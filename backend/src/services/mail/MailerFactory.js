/**
 * MailerFactory - Factory pattern for outgoing email.
 *
 *   MAIL_PROVIDER=console (default) - prints the email to the server log and keeps
 *                                     the last messages in memory (demo + tests)
 *   MAIL_PROVIDER=brevo             - Brevo HTTPS API (works on hosts that block SMTP,
 *                                     like Render's free plan). Needs BREVO_API_KEY.
 *   MAIL_PROVIDER=smtp              - any SMTP server via nodemailer. Needs SMTP_URL.
 *
 * Every mailer has the same method: send({ to, subject, text, html }).
 */
const config = require('../../config');

class ConsoleMailer {
  constructor() { this.outbox = []; this.name = 'console'; }

  async send(message) {
    this.outbox.unshift({ ...message, at: new Date() });
    this.outbox.length = Math.min(this.outbox.length, 50);
    if (config.env !== 'test') console.log(`[mail] to ${message.to}: ${message.subject}\n${message.text}\n`);
    return { delivered: false, logged: true };
  }
}

class BrevoMailer {
  constructor(apiKey, from) { this.apiKey = apiKey; this.from = from; this.name = 'brevo'; }

  async send({ to, subject, text, html }) {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': this.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sender: { email: this.from, name: config.mailFromName }, to: [{ email: to }], subject, textContent: text, htmlContent: html || undefined }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Brevo responded ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return { delivered: true };
  }
}

class SmtpMailer {
  constructor(url, from) { this.url = url; this.from = from; this.name = 'smtp'; }

  async send({ to, subject, text, html }) {
    if (!this.transport) this.transport = require('nodemailer').createTransport(this.url);
    await this.transport.sendMail({ from: `"${config.mailFromName}" <${this.from}>`, to, subject, text, html });
    return { delivered: true };
  }
}

class MailerFactory {
  static #mailer = null;

  static create(provider = config.mailProvider) {
    if (provider === 'brevo' && config.brevoApiKey) return new BrevoMailer(config.brevoApiKey, config.mailFrom);
    if (provider === 'smtp' && config.smtpUrl) return new SmtpMailer(config.smtpUrl, config.mailFrom);
    return new ConsoleMailer();
  }

  static get() {
    if (!MailerFactory.#mailer) MailerFactory.#mailer = MailerFactory.create();
    return MailerFactory.#mailer;
  }

  static set(mailer) { MailerFactory.#mailer = mailer; }

  /** True when emails really leave the server (not just logged). */
  static get delivers() { return MailerFactory.get().name !== 'console'; }
}

module.exports = { MailerFactory, ConsoleMailer };
