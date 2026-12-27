const { rateLimit } = require('express-rate-limit');
const env = require('../config/env');
const { fail } = require('../services/errors');

// CSRF: cookies are SameSite=Lax, and every write must also carry a custom header (which a cross-site
// form cannot set, and cross-site fetch cannot send without passing CORS) from our own origin.
function csrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (req.get('x-ajaira') !== '1' || (origin && origin !== env.appUrl && (env.prod || origin !== `http://${req.get('host')}`))) fail(403, 'Request blocked. Refresh the page and try again.');
  next();
}
const limit = (max, minutes, message = 'You are going a bit fast. Please wait a moment and try again.') =>
  rateLimit({ windowMs: minutes * 60000, limit: process.env.NODE_ENV === 'test' ? 100000 : max, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: message } });
module.exports = { csrf, limit };
