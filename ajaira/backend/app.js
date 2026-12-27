const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const env = require('./config/env');
const { loadUser } = require('./middleware/auth');
const { csrf, limit } = require('./middleware/security');
const media = require('./services/media');

const app = express();
app.set('trust proxy', env.trustProxy);
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
  imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'], mediaSrc: ["'self'", 'blob:', 'https://res.cloudinary.com'],
  connectSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"], upgradeInsecureRequests: env.prod ? [] : null
} } }));

app.use('/api', cors({ origin: env.appUrl, credentials: true }), limit(600, 5), express.json({ limit: '50kb' }), cookieParser(), loadUser, csrf, (req, res, next) => { req.body ??= {}; next(); }, require('./validators').scalars,
  (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, require('./routes'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// In production Netlify serves the frontend; locally (or on a single host) Express does.
const web = path.join(__dirname, '../frontend');
app.use('/uploads', express.static(media.LOCAL_DIR, { maxAge: '7d', immutable: true }));
app.use(express.static(web, { index: false, extensions: ['html'] }));
const page = file => (req, res) => res.sendFile(path.join(web, file));
app.get('/', cookieParser(), loadUser, (req, res) => req.user ? res.redirect('/home') : res.sendFile(path.join(web, 'index.html')));
app.get('/admin', page('admin/index.html'));
app.get(/^\/(home|explore|notifications|messages|bookmarks|settings|search|post|tag|u|login|register|forgot|reset|verify|onboarding)(\/.*)?$/, page('app.html'));
app.use((req, res) => res.status(404).sendFile(path.join(web, '404.html')));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.name === 'MulterError') return res.status(413).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large (30 MB maximum).' : 'Too many files.' });
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(`${req.method} ${req.originalUrl}`, err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong on our side. Please try again.' : err.type === 'entity.parse.failed' ? 'Malformed request.' : err.message, code: err.code });
});
module.exports = app;
