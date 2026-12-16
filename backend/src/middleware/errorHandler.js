/** Central error handler: every failure becomes { status: "error", message, details? }. */
const config = require('../config');

function notFound(req, res) {
  res.status(404).json({ status: 'error', message: `No API route for ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  let status = err.statusCode || err.status || 500;
  let message = err.message || 'Something went wrong';

  if (err.type === 'entity.parse.failed') { status = 400; message = 'Request body is not valid JSON'; }
  else if (err.type === 'entity.too.large') { status = 413; message = 'Request body is too large'; }
  else if (err.name === 'ValidationError') { status = 400; message = Object.values(err.errors).map((e) => e.message).join(', '); }
  else if (err.code === 11000) { status = 409; message = 'That value is already in use'; }
  else if (err.name === 'MulterError') { status = 400; message = err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large (photos up to 3 MB, videos up to 12 MB)' : err.message; }

  if (status >= 500) {
    console.error('[error]', err);
    if (config.env === 'production') message = 'Something went wrong on our side. Please try again.';
  }
  const body = { status: 'error', message };
  if (err.details !== undefined) body.details = err.details;
  res.status(status).json(body);
}

module.exports = { notFound, errorHandler };
