/**
 * Verifies a Google Sign-In ID token (from Google Identity Services in the browser).
 * Only the public Client ID is needed - Google signs the token, and we check that
 * signature, the audience (our Client ID) and the expiry before trusting it.
 *
 * The verifier is replaceable so tests can run without contacting Google.
 */
const config = require('../config');
const AppError = require('../utils/AppError');

let client = null;

async function googleVerifier(idToken) {
  if (!client) {
    const { OAuth2Client } = require('google-auth-library');
    client = new OAuth2Client(config.googleClientId);
  }
  try {
    const ticket = await client.verifyIdToken({ idToken, audience: config.googleClientId });
    return ticket.getPayload();
  } catch {
    throw AppError.unauthorized('Google sign-in could not be verified. Please try again.');
  }
}

let verifier = googleVerifier;

module.exports = {
  verify: (idToken) => verifier(idToken),
  setVerifier: (fn) => { verifier = fn || googleVerifier; },
};
