const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('../config/db');
const env = require('../config/env');
const email = require('../services/email');
const rt = require('../services/realtime');
const { fail } = require('../services/errors');
const auth = require('../middleware/auth');
const jwt = require('jsonwebtoken');

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
async function issueToken(table, userId, minutes) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.q(`DELETE FROM ${table} WHERE user_id=:userId`, { userId });
  await db.q(`INSERT INTO ${table} (token_hash,user_id,expires_at) VALUES (:h,:userId, UTC_TIMESTAMP() + INTERVAL :minutes MINUTE)`, { h: sha(token), userId, minutes });
  return token;
}
const sendVerification = async (userId, to) => email(to, 'Verify your AJAIRA email', 'Confirm your email address. This link works for 24 hours.', `${env.appUrl}/verify?token=${await issueToken('email_verification_tokens', userId, 1440)}`);

exports.sendVerification = sendVerification;
exports.available = async (req, res) => {
  const { username = '', email: mail = '' } = req.query;
  const row = await db.one('SELECT 1 FROM users WHERE username=:u OR email=:e LIMIT 1', { u: String(username).toLowerCase(), e: String(mail).toLowerCase() });
  res.json({ available: !row });
};
exports.register = async (req, res) => {
  const { name, username, password } = req.body, mail = req.body.email.toLowerCase();
  const open = await db.one("SELECT value FROM platform_settings WHERE name='registration_open'");
  if (open?.value !== '1') fail(403, 'New registrations are closed right now.');
  const hash = await bcrypt.hash(password, 12);
  let userId;
  try {
    userId = await db.tx(async t => {
      const r = await t.q('INSERT INTO users (username,email,password_hash) VALUES (:username,:mail,:hash)', { username, mail, hash });
      await t.q('INSERT INTO user_profiles (user_id,display_name) VALUES (:id,:name)', { id: r.insertId, name });
      return r.insertId;
    });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') fail(409, /email/.test(e.message.split('for key')[1]) ? 'An account with that email already exists.' : 'That username is taken.');
    throw e;
  }
  await sendVerification(userId, mail);
  await auth.startSession(req, res, userId, true);
  res.status(201).json({ ok: true });
};
exports.login = async (req, res) => {
  const { identifier, password, remember } = req.body;
  const user = await db.one('SELECT * FROM users WHERE username=:i OR email=:i', { i: identifier.toLowerCase() });
  // Compare even when the account is missing so timing does not reveal which accounts exist.
  const ok = await bcrypt.compare(password, user?.password_hash || '$2b$12$C6UzMDM.H6dfI/f/IKcEeO.2y9tF0x8H0l8o6qS9w5pQJmWqzQm6e');
  if (!user || !ok) fail(401, 'That username or password is not right.');
  if (user.status === 'banned') fail(403, 'This account has been banned.');
  if (user.status === 'suspended') {
    if (!user.suspended_until || new Date(user.suspended_until) > new Date()) fail(403, 'This account is suspended.' + (user.suspended_until ? ` Try again after ${new Date(user.suspended_until).toDateString()}.` : ''));
  }
  if (user.status !== 'active') await db.q("UPDATE users SET status='active', suspended_until=NULL WHERE id=:id", { id: user.id });
  await auth.startSession(req, res, user.id, !!remember);
  res.json({ ok: true });
};
exports.logout = async (req, res) => {
  if (req.user) await db.q('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE id=:sid', { sid: req.user.sid });
  res.clearCookie(auth.COOKIE, auth.cookieOptions).json({ ok: true });
};
exports.me = async (req, res) => {
  if (!req.user) return res.json({ user: null });
  const me = await db.one(`SELECT u.id,u.username,u.email,u.email_verified_at, pr.* FROM users u JOIN user_profiles pr ON pr.user_id=u.id WHERE u.id=:me`, { me: req.me });
  const counts = await db.one(`SELECT (SELECT COUNT(*) FROM notifications n LEFT JOIN users au ON au.id=n.actor_id WHERE n.user_id=:me AND n.read_at IS NULL AND (n.actor_id IS NULL OR au.status='active')) notifications,
    (SELECT COUNT(*) FROM messages m JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=:me JOIN users su ON su.id=m.sender_id AND su.status='active'
      WHERE m.sender_id<>:me AND m.id>cm.last_read_id AND m.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id=:me AND b.target_id=m.sender_id) OR (b.user_id=m.sender_id AND b.target_id=:me))) messages`, { me: req.me });
  const announcement = (await db.one("SELECT value FROM platform_settings WHERE name='announcement'"))?.value || '';
  res.json({ user: {
    id: me.id, username: me.username, email: me.email, emailVerified: !!me.email_verified_at, role: req.user.role || null,
    name: me.display_name, bio: me.bio, website: me.website, location: me.location, avatar: me.avatar_url, cover: me.cover_url, verified: !!me.is_verified,
    interests: me.interests ? me.interests.split(',') : [], private: !!me.is_private, messagePermission: me.message_permission,
    commentPermission: me.comment_permission, mentionPermission: me.mention_permission, showOnline: !!me.show_online, onboarded: !!me.onboarded
  }, counts, announcement, verificationRequired: env.requireVerification });
};
// Short-lived token for the Socket.IO handshake (the socket may live on a different host than the cookie).
exports.socketToken = (req, res) => res.json({ token: jwt.sign({ sid: req.user.sid, uid: req.me }, env.jwtSecret, { expiresIn: '2m' }) });
exports.verifyEmail = async (req, res) => {
  const row = await db.one('SELECT user_id FROM email_verification_tokens WHERE token_hash=:h AND expires_at>UTC_TIMESTAMP()', { h: sha(req.body.token) });
  if (!row) fail(400, 'That verification link is invalid or has expired.');
  await db.q('UPDATE users SET email_verified_at=UTC_TIMESTAMP() WHERE id=:id', { id: row.user_id });
  await db.q('DELETE FROM email_verification_tokens WHERE user_id=:id', { id: row.user_id });
  res.json({ ok: true });
};
exports.resend = async (req, res) => {
  const u = await db.one('SELECT email, email_verified_at FROM users WHERE id=:me', { me: req.me });
  if (!u.email_verified_at) await sendVerification(req.me, u.email);
  res.json({ ok: true });
};
exports.forgot = async (req, res) => {
  const u = await db.one("SELECT id,email FROM users WHERE email=:e AND status<>'banned'", { e: req.body.email.toLowerCase() });
  // Not awaited: the response is identical and equally fast whether or not the account exists.
  if (u) issueToken('password_reset_tokens', u.id, 30).then(t => email(u.email, 'Reset your AJAIRA password', 'Use this link within 30 minutes. Ignore this email if you did not ask for it.', `${env.appUrl}/reset?token=${t}`)).catch(console.error);
  res.json({ ok: true });
};
async function setPassword(userId, password, keepSession = '') {
  await db.q('UPDATE users SET password_hash=:h WHERE id=:userId', { h: await bcrypt.hash(password, 12), userId });
  await db.q('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=:userId AND id<>:keepSession AND revoked_at IS NULL', { userId, keepSession });
  rt.kick(userId);
  const u = await db.one('SELECT email FROM users WHERE id=:userId', { userId });
  email(u.email, 'Your AJAIRA password was changed', 'If this was not you, reset your password immediately.', env.appUrl + '/forgot');
}
exports.reset = async (req, res) => {
  const row = await db.one('SELECT user_id FROM password_reset_tokens WHERE token_hash=:h AND expires_at>UTC_TIMESTAMP()', { h: sha(req.body.token) });
  if (!row) fail(400, 'That reset link is invalid or has expired.');
  await db.q('DELETE FROM password_reset_tokens WHERE user_id=:id', { id: row.user_id });
  await setPassword(row.user_id, req.body.password);
  res.json({ ok: true });
};
exports.changePassword = async (req, res) => {
  const u = await db.one('SELECT password_hash FROM users WHERE id=:me', { me: req.me });
  if (!(await bcrypt.compare(req.body.current, u.password_hash))) fail(403, 'Your current password is not right.');
  await setPassword(req.me, req.body.password, req.user.sid);
  res.json({ ok: true });
};
