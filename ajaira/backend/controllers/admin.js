const db = require('../config/db');
const rt = require('../services/realtime');
const { fail } = require('../services/errors');
const { notify } = require('../services/notify');
const { purge } = require('./misc');

const audit = (req, action, detail) => db.q('INSERT INTO admin_audit_logs (admin_id,action,detail,ip) VALUES (:a,:action,:detail,:ip)', { a: req.me, action, detail: String(detail).slice(0, 500), ip: req.ip || '' });
const record = (req, action, type, id, reason) => db.q('INSERT INTO moderation_actions (admin_id,action,target_type,target_id,reason) VALUES (:a,:action,:type,:id,:reason)', { a: req.me, action, type, id, reason });

exports.me = async (req, res) => res.json({ role: req.user.role, permissions: (await db.q('SELECT permission FROM admin_permissions WHERE role=:r', { r: req.user.role })).map(x => x.permission) });
exports.dashboard = async (req, res) => {
  const totals = await db.one(`SELECT (SELECT COUNT(*) FROM users) accounts, (SELECT COUNT(*) FROM users WHERE created_at>UTC_TIMESTAMP()-INTERVAL 7 DAY) newThisWeek,
    (SELECT COUNT(DISTINCT user_id) FROM user_sessions WHERE created_at>UTC_TIMESTAMP()-INTERVAL 7 DAY) signedInThisWeek, (SELECT COUNT(*) FROM posts) posts,
    (SELECT COUNT(*) FROM post_reactions) reactions, (SELECT COUNT(*) FROM comments) comments, (SELECT COUNT(*) FROM reports WHERE status='open') openReports,
    (SELECT COUNT(*) FROM users WHERE status IN ('suspended','banned')) sanctioned`);
  const growth = await db.q("SELECT DATE_FORMAT(created_at,'%Y-%m-%d') d, COUNT(*) n FROM users WHERE created_at>UTC_TIMESTAMP()-INTERVAL 30 DAY GROUP BY d ORDER BY d");
  res.json({ totals, growth });
};
exports.users = async (req, res) => {
  const q = '%' + String(req.query.q || '').replace(/[\\%_]/g, '\\$&') + '%';
  const rows = await db.q(`SELECT u.id,u.username,u.email,u.status,u.created_at createdAt,pr.display_name name,pr.is_verified verified, ar.role,
    (SELECT COUNT(*) FROM posts p WHERE p.user_id=u.id) posts, (SELECT COUNT(*) FROM reports r WHERE r.target_type='user' AND r.target_id=u.id) reports
    FROM users u JOIN user_profiles pr ON pr.user_id=u.id LEFT JOIN admin_roles ar ON ar.user_id=u.id WHERE u.username LIKE :q OR u.email LIKE :q OR pr.display_name LIKE :q ORDER BY u.id DESC LIMIT 50`, { q });
  res.json({ users: rows });
};
exports.sanction = async (req, res) => {
  const { action, reason, days } = req.body, id = req.params.id;
  const target = await db.one('SELECT u.id,u.username,ar.role FROM users u LEFT JOIN admin_roles ar ON ar.user_id=u.id WHERE u.id=:id', { id });
  if (!target) fail(404, 'Account not found.');
  if (target.id === req.me || target.role) fail(403, 'Administrator accounts cannot be sanctioned. Remove the role first.');
  const status = { suspend: 'suspended', ban: 'banned', restore: 'active' }[action];
  await db.q(`UPDATE users SET status=:status, suspended_until=${action === 'suspend' && days ? 'UTC_TIMESTAMP()+INTERVAL :days DAY' : 'NULL'} WHERE id=:id`, { status, days: Number(days), id });
  if (status !== 'active') { await db.q('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=:id', { id }); rt.kick(target.id); }
  await record(req, action, 'user', id, reason);
  await audit(req, action + '_user', `@${target.username}: ${reason}`);
  res.json({ ok: true });
};
exports.verify = async (req, res) => {
  await db.q('UPDATE user_profiles SET is_verified=:v WHERE user_id=:id', { v: !!req.body.verified, id: req.params.id });
  await audit(req, req.body.verified ? 'verify' : 'unverify', 'user ' + req.params.id);
  res.json({ ok: true });
};
exports.reports = async (req, res) => {
  const rows = await db.q(`SELECT r.id,r.target_type type,r.target_id targetId,r.reason,r.details,r.status,r.created_at createdAt, e.snapshot, u.username reporter
    FROM reports r LEFT JOIN report_evidence e ON e.report_id=r.id LEFT JOIN users u ON u.id=r.reporter_id WHERE r.status=:status ORDER BY r.id LIMIT 50`, { status: req.query.status || 'open' });
  // Private-message evidence: only the reported message is shown, never the conversation.
  res.json({ reports: rows.map(r => ({ ...r, snapshot: JSON.parse(r.snapshot || '{}') })) });
};
exports.resolve = async (req, res) => {
  const report = await db.one("SELECT * FROM reports WHERE id=:id AND status='open'", { id: req.params.id });
  if (!report) fail(404, 'Report not found or already handled.');
  const { decision, reason } = req.body, t = report.target_type, id = report.target_id;
  if (decision === 'remove') {
    const sql = { post: 'UPDATE posts SET removed_at=UTC_TIMESTAMP() WHERE id=:id', comment: 'UPDATE comments SET removed_at=UTC_TIMESTAMP() WHERE id=:id', message: 'UPDATE messages SET deleted_at=UTC_TIMESTAMP() WHERE id=:id' }[t];
    if (!sql) fail(422, 'Sanction accounts from the Users tab.');
    const owner = await db.one({ post: 'SELECT user_id u FROM posts WHERE id=:id', comment: 'SELECT user_id u FROM comments WHERE id=:id', message: 'SELECT sender_id u FROM messages WHERE id=:id' }[t], { id });
    await db.q(sql, { id });
    if (owner) await notify(owner.u, null, 'system', { text: `Your ${t} was removed: ${reason}`.slice(0, 280) });
    await record(req, 'remove', t, id, reason);
  }
  await db.q(`UPDATE reports SET status=:s, resolved_at=UTC_TIMESTAMP() WHERE target_type=:t AND target_id=:id AND status='open'`, { s: decision === 'dismiss' ? 'dismissed' : 'resolved', t, id });
  await audit(req, 'report_' + decision, `report #${report.id} ${t} ${id}: ${reason}`);
  res.json({ ok: true });
};
exports.audit = async (req, res) => res.json({ logs: await db.q('SELECT l.id,l.action,l.detail,l.created_at createdAt,u.username admin FROM admin_audit_logs l LEFT JOIN users u ON u.id=l.admin_id ORDER BY l.id DESC LIMIT 100') });
exports.settings = async (req, res) => res.json(Object.fromEntries((await db.q('SELECT name,value FROM platform_settings')).map(r => [r.name, r.value])));
exports.saveSettings = async (req, res) => {
  for (const name of ['registration_open', 'announcement', 'guidelines']) {
    if (typeof req.body[name] !== 'string') continue;
    await db.q('UPDATE platform_settings SET value=:v WHERE name=:name', { name, v: req.body[name].slice(0, 5000) });
    await audit(req, 'setting', name);
  }
  res.json({ ok: true });
};
exports.admins = async (req, res) => res.json({ admins: await db.q('SELECT u.id,u.username,ar.role FROM admin_roles ar JOIN users u ON u.id=ar.user_id ORDER BY u.username') });
exports.setAdmin = async (req, res) => {
  const user = await db.one('SELECT id FROM users WHERE username=:u', { u: req.body.username });
  if (!user) fail(404, 'No account with that username.');
  if (user.id === req.me) fail(403, 'You cannot change your own role.');
  if (req.body.role === 'none') await db.q('DELETE FROM admin_roles WHERE user_id=:id', user);
  else await db.q('INSERT INTO admin_roles (user_id,role) VALUES (:id,:role) ON DUPLICATE KEY UPDATE role=:role', { id: user.id, role: req.body.role });
  await audit(req, 'admin_role', `@${req.body.username} → ${req.body.role}`);
  res.json({ ok: true });
};
exports.posts = async (req, res) => {
  const q = '%' + String(req.query.q || '').replace(/[\\%_]/g, '\\$&') + '%';
  // Only public and followers posts are listed; "only me" posts stay private.
  const posts = await db.q(`SELECT p.id, p.body, p.visibility, p.created_at createdAt, p.removed_at removedAt, u.username,
    (SELECT COUNT(*) FROM post_media m WHERE m.post_id=p.id) files, (SELECT COUNT(*) FROM reports r WHERE r.target_type='post' AND r.target_id=p.id) reports
    FROM posts p JOIN users u ON u.id=p.user_id WHERE p.visibility<>'only_me' AND (p.body LIKE :q OR u.username LIKE :q) ORDER BY p.id DESC LIMIT 50`, { q });
  res.json({ posts });
};
exports.moderatePost = async (req, res) => {
  const { action, reason } = req.body, id = req.params.id;
  const found = await db.one('SELECT user_id u FROM posts WHERE id=:id', { id });
  if (!found) fail(404, 'Post not found.');
  await db.q(`UPDATE posts SET removed_at=${action === 'remove' ? 'UTC_TIMESTAMP()' : 'NULL'} WHERE id=:id`, { id });
  if (action === 'remove') await notify(found.u, null, 'system', { text: `Your post was removed: ${reason}`.slice(0, 280) });
  await record(req, action, 'post', id, reason);
  await audit(req, action + '_post', `post ${id}: ${reason}`);
  res.json({ ok: true });
};
exports.deleteUser = async (req, res) => {
  const target = await db.one('SELECT u.id,u.username,ar.role FROM users u LEFT JOIN admin_roles ar ON ar.user_id=u.id WHERE u.id=:id', { id: req.params.id });
  if (!target) fail(404, 'Account not found.');
  if (target.id === req.me || target.role) fail(403, 'Administrator accounts cannot be deleted. Remove the role first.');
  await purge(target.id);
  await audit(req, 'delete_user', `@${target.username}: ${req.body.reason}`);
  res.json({ ok: true });
};
