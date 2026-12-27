const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const db = require('../config/db');
const env = require('../config/env');
const { fail } = require('../services/errors');
const COOKIE = 'ajaira_session';
const cookieOptions = { httpOnly: true, secure: env.prod, sameSite: 'lax', path: '/' };

async function startSession(req, res, userId, remember) {
  const sid = crypto.randomUUID(), days = remember ? 30 : 1;
  await db.q('INSERT INTO user_sessions (id,user_id,user_agent,ip,expires_at) VALUES (:sid,:userId,:ua,:ip, UTC_TIMESTAMP() + INTERVAL :days DAY)',
    { sid, userId, days, ua: (req.get('user-agent') || '').slice(0, 255), ip: req.ip || '' });
  res.cookie(COOKIE, jwt.sign({ sid, uid: userId }, env.jwtSecret, { expiresIn: days + 'd' }), { ...cookieOptions, ...(remember && { maxAge: days * 864e5 }) });
}
// A valid signature is not enough: the session must still exist and the account must be usable.
async function resolveSession(token) {
  if (!token) return null;
  let data;
  try { data = jwt.verify(token, env.jwtSecret); } catch { return null; }
  const row = await db.one(`SELECT u.id, u.username, u.email_verified_at, ar.role, s.id sid FROM user_sessions s
    JOIN users u ON u.id=s.user_id LEFT JOIN admin_roles ar ON ar.user_id=u.id
    WHERE s.id=:sid AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP() AND u.status='active'`, { sid: data.sid });
  return row && { id: row.id, username: row.username, verified: !!row.email_verified_at, role: row.role, sid: row.sid };
}
async function loadUser(req, res, next) {
  req.user = await resolveSession(req.cookies[COOKIE]);
  req.me = req.user?.id || 0;
  next();
}
const requireAuth = (req, res, next) => req.user ? next() : next(Object.assign(new Error('Please sign in to continue.'), { status: 401 }));
const requireVerified = (req, res, next) => !env.requireVerification || req.user.verified ? next() : fail(403, 'Verify your email address to do that.', 'UNVERIFIED');
const requirePermission = permission => async (req, res, next) => {
  if (!req.user?.role || !(await db.one('SELECT 1 FROM admin_permissions WHERE role=:role AND permission=:permission', { role: req.user.role, permission }))) fail(403, 'You do not have permission to do that.');
  next();
};
module.exports = { COOKIE, cookieOptions, startSession, resolveSession, loadUser, requireAuth, requireVerified, requirePermission };
