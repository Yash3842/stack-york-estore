/**
 * Central configuration. Every setting comes from environment variables
 * (see .env.example) so the same code runs locally, in Docker and in the cloud.
 */
require('dotenv').config({ quiet: true });

const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5050,

  // "mongo" (default) or "memory". The DAOFactory picks the DAO family from this,
  // so the data store is swappable without touching any business logic.
  dataStore: (process.env.DATA_STORE || 'mongo').toLowerCase(),
  mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/estore',

  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',

  // Payment: "http" calls the separate payment-service; "local" runs the same
  // rule in-process (used by tests and when the service is not running).
  paymentMode: (process.env.PAYMENT_MODE || 'http').toLowerCase(),
  paymentServiceUrl: process.env.PAYMENT_SERVICE_URL || 'http://localhost:5001',
  // Free cloud hosts put idle services to sleep; waking one can take ~50 s.
  paymentTimeoutMs: Number(process.env.PAYMENT_TIMEOUT_MS) || 8000,

  // Public OAuth Client ID from Google Cloud Console. Empty = Google sign-in hidden.
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',

  // Email: "console" (log only, default), "brevo" (HTTPS API) or "smtp".
  mailProvider: (process.env.MAIL_PROVIDER || 'console').toLowerCase(),
  mailFrom: process.env.MAIL_FROM || 'no-reply@stackyork.example',
  mailFromName: process.env.MAIL_FROM_NAME || 'Stack@York',
  brevoApiKey: process.env.BREVO_API_KEY || '',
  smtpUrl: process.env.SMTP_URL || '',
  // Demo only: when no real mail provider is set, return codes in the API response.
  showDemoCodes: process.env.SHOW_DEMO_CODES !== 'false',

  corsOrigin: process.env.CORS_ORIGIN || '*',
  lowStockThreshold: Number(process.env.LOW_STOCK_THRESHOLD) || 3,

  // Seed the database with sample data on start-up if it is empty.
  seedOnStart: process.env.SEED_ON_START === 'true',
  // Sample customer/admin accounts with sample orders and reviews. Only for the automated tests
  // (or DEMO_USERS=true); a real deployment has no shared demo logins.
  demoUsers: process.env.DEMO_USERS === 'true' || process.env.NODE_ENV === 'test',
  // The one administrator: the account with this email is the admin, every other account is a customer.
  adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
};

module.exports = config;
