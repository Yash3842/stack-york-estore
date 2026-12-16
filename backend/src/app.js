/**
 * Express application. Kept separate from server.js so tests can import the
 * app without opening a port or a database connection.
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const config = require('./config');
const { router, UPLOAD_DIR } = require('./routes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const FRONTEND_DIR = path.join(__dirname, '..', '..', 'frontend');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',') }));
  app.use(express.json({ limit: '200kb' }));
  // Language for server-written text (chat replies): "Accept-Language: fr-CA" -> French.
  app.use((req, _res, next) => { req.lang = /^fr\b/i.test(req.headers['accept-language'] || '') ? 'fr' : 'en'; next(); });

  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

  app.use('/api', router);
  app.use('/api', notFound);

  // Serve the frontend (views) from the same origin when it is present.
  if (fs.existsSync(FRONTEND_DIR)) {
    app.use(express.static(FRONTEND_DIR, { extensions: ['html'] }));
  }

  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
