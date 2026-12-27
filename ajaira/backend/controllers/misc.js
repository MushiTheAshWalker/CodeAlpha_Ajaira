// Notifications, settings, reports, collections, stories and creator insights.
const db = require('../config/db');
const media = require('../services/media');
const { fail } = require('../services/errors');
const U = require('../services/users');
const { TYPES } = require('../services/notify');
const { requirePost, canSeePost } = require('../services/posts');
const { notBlocked } = require('../services/visibility');
const auth = require('../middleware/auth');
const bcrypt = require('bcryptjs');
const rt = require('../services/realtime');

exports.notifications = async (req, res) => {
  const cursor = Number(req.query.cursor) || Number.MAX_SAFE_INTEGER;
  const rows = await db.q(`SELECT n.* FROM notifications n LEFT JOIN users u ON u.id=n.actor_id WHERE n.user_id=:me AND n.id<:cursor AND (n.actor_id IS NULL OR (u.status='active' AND ${notBlocked('n.actor_id')})) ORDER BY n.id DESC LIMIT 25`, { me: req.me, cursor });
  const actors = await U.cards([...new Set(rows.map(r => r.actor_id).filter(Boolean))]);
  res.json({ notifications: rows.map(r => ({ id: r.id, type: r.type, postId: r.post_id, commentId: r.comment_id, text: r.text, actor: actors.get(r.actor_id) || null, createdAt: r.created_at, read: !!r.read_at })),
    next: rows.length === 25 ? rows.at(-1).id : null });
};
exports.readNotifications = async (req, res) => {
  await db.q(`UPDATE notifications SET read_at=COALESCE(read_at,UTC_TIMESTAMP()) WHERE user_id=:me ${req.params.id ? 'AND id=:id' : ''}`, { me: req.me, id: req.params.id });
  res.json({ ok: true });
};
exports.deleteNotification = async (req, res) => { await db.q('DELETE FROM notifications WHERE id=:id AND user_id=:me', { id: req.params.id, me: req.me }); res.json({ ok: true }); };
exports.preferences = async (req, res) => {
  const rows = await db.q('SELECT type, enabled FROM notification_preferences WHERE user_id=:me', { me: req.me });
  res.json(Object.fromEntries(TYPES.filter(t => t !== 'system').map(t => [t, rows.find(r => r.type === t)?.enabled !== 0])));
};
exports.setPreference = async (req, res) => {
  const { type, enabled } = req.body;
  if (!TYPES.includes(type) || type === 'system') fail(422, 'Unknown notification type.');
  await db.q('INSERT INTO notification_preferences (user_id,type,enabled) VALUES (:me,:type,:e) ON DUPLICATE KEY UPDATE enabled=:e', { me: req.me, type, e: !!enabled });
  res.json({ ok: true });
};

exports.sessions = async (req, res) => {
  const rows = await db.q('SELECT id, user_agent agent, ip, created_at createdAt FROM user_sessions WHERE user_id=:me AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() ORDER BY created_at DESC', { me: req.me });
  res.json({ sessions: rows.map(r => ({ ...r, current: r.id === req.user.sid })) });
};
exports.revokeSession = async (req, res) => {
  await db.q('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE id=:id AND user_id=:me', { id: req.params.id, me: req.me });
  rt.kick(req.me);
  res.json({ ok: true });
};
exports.exportData = async (req, res) => {
  const me = { me: req.me }, q = sql => db.q(sql, me);
  const data = {
    exportedAt: new Date(),
    account: (await q('SELECT u.username,u.email,u.created_at,pr.display_name,pr.bio,pr.website,pr.location,pr.interests,pr.avatar_url,pr.cover_url FROM users u JOIN user_profiles pr ON pr.user_id=u.id WHERE u.id=:me'))[0],
    posts: await q('SELECT id,body,visibility,created_at FROM posts WHERE user_id=:me'),
    media: await q('SELECT m.post_id,m.url,m.alt FROM post_media m JOIN posts p ON p.id=m.post_id WHERE p.user_id=:me'),
    comments: await q('SELECT post_id,body,created_at FROM comments WHERE user_id=:me'),
    reactions: await q('SELECT post_id,type,created_at FROM post_reactions WHERE user_id=:me'),
    following: await q('SELECT u.username FROM follows f JOIN users u ON u.id=f.followee_id WHERE f.follower_id=:me'),
    followers: await q('SELECT u.username FROM follows f JOIN users u ON u.id=f.follower_id WHERE f.followee_id=:me'),
    bookmarks: await q('SELECT post_id,created_at FROM bookmarks WHERE user_id=:me'),
    messagesSent: await q('SELECT conversation_id,body,created_at FROM messages WHERE sender_id=:me AND deleted_at IS NULL'),
    searches: await q('SELECT term,searched_at FROM search_history WHERE user_id=:me')
  };
  res.attachment(`ajaira-${req.user.username}.json`).json(data);
};
const confirmPassword = async req => {
  const u = await db.one('SELECT password_hash h FROM users WHERE id=:me', { me: req.me });
  if (!(await bcrypt.compare(String(req.body.password || ''), u.h))) fail(403, 'Your password is not right.');
  if (req.user.role === 'super_admin') fail(403, 'Hand over the Super Admin role before closing this account.');
};
exports.deactivate = async (req, res) => {
  await confirmPassword(req);
  await db.q("UPDATE users SET status='deactivated' WHERE id=:me", { me: req.me });
  await db.q('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=:me', { me: req.me });
  rt.kick(req.me);
  res.clearCookie(auth.COOKIE, auth.cookieOptions).json({ ok: true });
};
// Removes an account with everything it owns, including stored files.
const purge = async userId => {
  const me = { me: userId };
  const files = await db.q(`SELECT m.public_id id FROM post_media m JOIN posts p ON p.id=m.post_id WHERE p.user_id=:me
    UNION SELECT a.public_id FROM message_attachments a JOIN messages m ON m.id=a.message_id WHERE m.sender_id=:me
    UNION SELECT public_id FROM stories WHERE user_id=:me
    UNION SELECT avatar_id FROM user_profiles WHERE user_id=:me UNION SELECT cover_id FROM user_profiles WHERE user_id=:me`, me);
  rt.kick(userId);
  await db.tx(async t => {
    await t.q("DELETE w FROM posts w JOIN posts o ON o.id=w.repost_of_id WHERE o.user_id=:me AND w.body=''", me);
    await t.q('DELETE c FROM conversations c JOIN conversation_members m ON m.conversation_id=c.id WHERE m.user_id=:me', me);
    await t.q('DELETE FROM users WHERE id=:me', me);
  });
  media.remove(files.map(f => f.id));
};
exports.purge = purge;
exports.deleteAccount = async (req, res) => {
  await confirmPassword(req);
  await purge(req.me);
  res.clearCookie(auth.COOKIE, auth.cookieOptions).json({ ok: true });
};

exports.report = async (req, res) => {
  const { targetType, targetId, reason, details = '' } = req.body;
  let snapshot;
  if (targetType === 'post') snapshot = await requirePost(targetId, req.me);
  else if (targetType === 'comment') {
    snapshot = await db.one('SELECT * FROM comments WHERE id=:id AND removed_at IS NULL', { id: targetId });
    if (snapshot && !(await canSeePost(snapshot.post_id, req.me))) snapshot = null;
  } else if (targetType === 'message') snapshot = await db.one('SELECT m.* FROM messages m JOIN conversation_members cm ON cm.conversation_id=m.conversation_id AND cm.user_id=:me WHERE m.id=:id', { id: targetId, me: req.me });
  else snapshot = await db.one('SELECT u.id,u.username,pr.display_name,pr.bio,pr.avatar_url FROM users u JOIN user_profiles pr ON pr.user_id=u.id WHERE u.id=:id', { id: targetId });
  if (!snapshot) fail(404, 'That content is not available.');
  if (targetType === 'post') snapshot.media = await db.q('SELECT url,type FROM post_media WHERE post_id=:id', { id: targetId });
  if (targetType === 'message') snapshot.attachments = await db.q('SELECT url FROM message_attachments WHERE message_id=:id', { id: targetId });
  try {
    await db.tx(async t => {
      const r = await t.q('INSERT INTO reports (reporter_id,target_type,target_id,reason,details) VALUES (:me,:targetType,:targetId,:reason,:details)', { me: req.me, targetType, targetId, reason, details });
      await t.q('INSERT INTO report_evidence (report_id,snapshot) VALUES (:id,:s)', { id: r.insertId, s: JSON.stringify(snapshot) });
    });
  } catch (e) { if (e.code !== 'ER_DUP_ENTRY') throw e; }
  res.status(201).json({ ok: true });
};

const ownCollection = async req => (await db.one('SELECT id FROM bookmark_collections WHERE id=:id AND user_id=:me', { id: req.params.id, me: req.me })) || fail(404, 'Collection not found.');
exports.collections = async (req, res) => res.json({ collections: await db.q('SELECT c.id,c.name,(SELECT COUNT(*) FROM collection_posts p WHERE p.collection_id=c.id) count FROM bookmark_collections c WHERE c.user_id=:me ORDER BY c.name', { me: req.me }) });
exports.saveCollection = async (req, res) => {
  if (req.params.id) await ownCollection(req);
  try {
    const r = await db.q(req.params.id ? 'UPDATE bookmark_collections SET name=:name WHERE id=:id' : 'INSERT INTO bookmark_collections (user_id,name) VALUES (:me,:name)', { id: req.params.id, me: req.me, name: req.body.name });
    res.json({ id: Number(req.params.id) || r.insertId });
  } catch (e) { if (e.code === 'ER_DUP_ENTRY') fail(409, 'You already have a collection with that name.'); throw e; }
};
exports.deleteCollection = async (req, res) => { const c = await ownCollection(req); await db.q('DELETE FROM bookmark_collections WHERE id=:id', c); res.json({ ok: true }); };
exports.collectionPost = async (req, res) => {
  const c = await ownCollection(req), p = { id: c.id, post: req.params.postId, me: req.me };
  if (req.method === 'DELETE') await db.q('DELETE FROM collection_posts WHERE collection_id=:id AND post_id=:post', p);
  else {
    await requirePost(p.post, req.me);
    await db.q('INSERT IGNORE INTO bookmarks (user_id,post_id) VALUES (:me,:post)', p);
    await db.q('INSERT IGNORE INTO collection_posts (collection_id,post_id) VALUES (:id,:post)', p);
  }
  res.json({ ok: true });
};

const storyVisible = `s.expires_at>UTC_TIMESTAMP() AND u.status='active' AND ${notBlocked('s.user_id')}
  AND (s.user_id=:me OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id=:me AND f.followee_id=s.user_id) OR (s.audience='public' AND pr.is_private=0))`;
const storyFrom = 'FROM stories s JOIN users u ON u.id=s.user_id JOIN user_profiles pr ON pr.user_id=s.user_id';
exports.stories = async (req, res) => {
  const rows = await db.q(`SELECT s.*, EXISTS(SELECT 1 FROM story_views v WHERE v.story_id=s.id AND v.user_id=:me) seen ${storyFrom}
    WHERE ${storyVisible} AND (s.user_id=:me OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id=:me AND f.followee_id=s.user_id))
    AND NOT EXISTS (SELECT 1 FROM mutes m WHERE m.user_id=:me AND m.target_id=s.user_id) ORDER BY s.id`, { me: req.me });
  const users = await U.cards([...new Set(rows.map(r => r.user_id))]);
  const groups = [...users.keys()].map(id => {
    const items = rows.filter(r => r.user_id === id).map(r => ({ id: r.id, url: r.url, type: r.type, createdAt: r.created_at, seen: !!r.seen }));
    return { user: users.get(id), mine: id === req.me, seen: items.every(i => i.seen), items };
  }).sort((a, b) => b.mine - a.mine || a.seen - b.seen);
  res.json({ groups });
};
exports.addStory = async (req, res) => {
  if (!req.file) fail(422, 'Choose a photo or video.');
  const m = await media.store(req.file, { video: true });
  await db.q('INSERT INTO stories (user_id,url,public_id,type,audience,expires_at) VALUES (:me,:url,:publicId,:type,:audience,UTC_TIMESTAMP()+INTERVAL 24 HOUR)', { ...m, me: req.me, audience: req.body.audience === 'public' ? 'public' : 'followers' });
  res.status(201).json({ ok: true });
};
exports.viewStory = async (req, res) => {
  const s = await db.one(`SELECT s.id,s.user_id ${storyFrom} WHERE s.id=:id AND ${storyVisible}`, { id: req.params.id, me: req.me });
  if (!s) fail(404, 'This story has ended.');
  if (s.user_id !== req.me) await db.q('INSERT IGNORE INTO story_views VALUES (:id,:me)', { id: s.id, me: req.me });
  res.json({ ok: true });
};
exports.storyViewers = async (req, res) => {
  if (!(await db.one('SELECT 1 FROM stories WHERE id=:id AND user_id=:me', { id: req.params.id, me: req.me }))) fail(404, 'Story not found.');
  const rows = await db.q(`SELECT ${U.cardCols} ${U.cardFrom} JOIN story_views v ON v.user_id=u.id WHERE v.story_id=:id AND ${notBlocked('u.id')}`, { id: req.params.id, me: req.me });
  res.json({ users: rows.map(U.card) });
};
exports.deleteStory = async (req, res) => {
  const s = await db.one('SELECT id,public_id FROM stories WHERE id=:id AND user_id=:me', { id: req.params.id, me: req.me });
  if (!s) fail(404, 'Story not found.');
  await db.q('DELETE FROM stories WHERE id=:id', s);
  media.remove([s.public_id]);
  res.json({ ok: true });
};
exports.insights = async (req, res) => {
  const me = { me: req.me };
  const daily = (table, join, date) => db.q(`SELECT DATE_FORMAT(${date},'%Y-%m-%d') d, COUNT(*) n FROM ${table} ${join} AND ${date} > UTC_TIMESTAMP() - INTERVAL 30 DAY GROUP BY d`, me);
  res.json({
    reactions: await daily('post_reactions x', 'JOIN posts p ON p.id=x.post_id WHERE p.user_id=:me AND x.user_id<>:me', 'x.created_at'),
    comments: await daily('comments x', 'JOIN posts p ON p.id=x.post_id WHERE p.user_id=:me AND x.user_id<>:me', 'x.created_at'),
    followers: await daily('follows x', 'WHERE x.followee_id=:me', 'x.created_at')
  });
};
