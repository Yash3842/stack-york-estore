/**
 * An error that carries an HTTP status code and optional details.
 * Services throw these; the central error handler turns them into
 * { status: "error", message, details } JSON responses.
 */
class AppError extends Error {
  constructor(statusCode, message, details) {
    super(message);
    this.statusCode = statusCode;
    if (details !== undefined) this.details = details;
  }

  static badRequest(msg, details) { return new AppError(400, msg, details); }
  static unauthorized(msg = 'Please log in to continue') { return new AppError(401, msg); }
  static forbidden(msg = 'You do not have permission to do that') { return new AppError(403, msg); }
  static notFound(msg = 'Not found') { return new AppError(404, msg); }
  static conflict(msg, details) { return new AppError(409, msg, details); }
}

module.exports = AppError;
