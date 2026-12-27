const { body, param, query, validationResult } = require('express-validator');
const RESERVED = ['admin', 'superadmin', 'ajaira', 'api', 'home', 'explore', 'search', 'login', 'register', 'settings', 'messages', 'notifications', 'bookmarks', 'support', 'about', 'privacy', 'terms', 'guidelines', 'contact', 'me', 'post', 'tag', 'uploads', 'assets', 'css', 'js', 'suggestions', 'requests', 'followers', 'following', 'list'];

// Only these body fields may be lists. Everything else must be a single value: validators such as
// isIn() check arrays element by element, so an empty array would otherwise slip through to SQL.
const LISTS = new Set(['interests']);
function scalars(req, res, next) {
  const bad = Object.entries(req.body || {}).find(([k, v]) => v !== null && typeof v === 'object' && !(LISTS.has(k) && Array.isArray(v)));
  if (bad) return res.status(422).json({ error: 'Invalid value.', fields: { [bad[0]]: 'Invalid value.' } });
  next();
}
const check = rules => [scalars, ...rules, (req, res, next) => {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();
  const list = errors.array();
  res.status(422).json({ error: list[0].msg, fields: Object.fromEntries(list.map(e => [e.path, e.msg])) });
}];
const username = body('username').isString().trim().toLowerCase().matches(/^[a-z0-9_](?:[a-z0-9_.]{1,22})[a-z0-9_]$/).withMessage('Usernames are 3–24 characters: letters, numbers, dots, underscores.')
  .not().isIn(RESERVED).withMessage('That username is reserved.');
const password = field => body(field).isString().isLength({ min: 8, max: 72 }).withMessage('Use 8–72 characters.').matches(/^(?=.*\p{L})(?=.*\d)/u).withMessage('Include at least one letter and one number.');
const text = (field, max, label = field) => body(field).optional().isString().trim().isLength({ max }).withMessage(`${label} can be at most ${max} characters.`);
const id = (name = 'id') => param(name).isInt({ min: 1 }).withMessage('Invalid id.').toInt();
module.exports = { scalars, check, username, password, text, id, body, param, query };
