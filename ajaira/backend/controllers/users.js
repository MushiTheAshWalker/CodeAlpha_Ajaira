const db = require('../config/db');
const media = require('../services/media');
const { fail, whole } = require('../services/errors');
const { notify } = require('../services/notify');
const U = require('../services/users');
const { notBlocked, postVisible, postFrom } = require('../services/visibility');
const { hydrate } = require('../services/posts');

async function relationship(me, id) {
  const r = await db.one(`SELECT
    EXISTS(SELECT 1 FROM follows WHERE follower_id=:me AND followee_id=:id) following,
    EXISTS(SELECT 1 FROM follows WHERE follower_id=:id AND followee_id=:me) followsYou,
    EXISTS(SELECT 1 FROM follow_requests WHERE follower_id=:me AND followee_id=:id) requested,
    EXISTS(SELECT 1 FROM blocks WHERE user_id=:me AND target_id=:id) blocked,
    EXISTS(SELECT 1 FROM mutes WHERE user_id=:me AND target_id=:id) muted,
    EXISTS(SELECT 1 FROM restrictions WHERE user_id=:me AND target_id=:id) restricted`, { me, id });
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, !!v]));
}
const canViewNetwork = (me, row, rel) => me === row.id || !row.is_private || rel.following;

exports.profile = async (req, res) => {
  const row = await U.findByUsername(req.params.username, req.me);
  const id = row.id, rel = await relationship(req.me, id);
  const extra = await db.one(`SELECT pr.website, pr.location, pr.cover_url, pr.pinned_post_id, pr.message_permission, u.created_at,
    (SELECT COUNT(*) FROM follows WHERE followee_id=u.id) followers, (SELECT COUNT(*) FROM follows WHERE follower_id=u.id) following,
    (SELECT COUNT(*) FROM posts WHERE user_id=u.id AND removed_at IS NULL AND repost_of_id IS NULL AND publish_at<=UTC_TIMESTAMP()) posts
    FROM users u JOIN user_profiles pr ON pr.user_id=u.id WHERE u.id=:id`, { id });
  const mutual = req.me && req.me !== id ? await db.q(`SELECT ${U.cardCols} ${U.cardFrom} JOIN follows a ON a.followee_id=u.id AND a.follower_id=:me
    JOIN follows b ON b.follower_id=u.id AND b.followee_id=:id WHERE u.status='active' LIMIT 3`, { me: req.me, id }) : [];
  res.json({
    ...U.card(row), website: extra.website, location: extra.location, cover: extra.cover_url, joinedAt: extra.created_at,
    followers: extra.followers, following: extra.following, posts: extra.posts, isMe: req.me === id, relationship: rel,
    canView: !rel.blocked && canViewNetwork(req.me, row, rel), mutual: mutual.map(U.card),
    canMessage: !!req.me && req.me !== id && !rel.blocked && (extra.message_permission === 'everyone' || (extra.message_permission === 'following' && rel.followsYou))
  });
};
exports.userPosts = async (req, res) => {
  const row = await U.findByUsername(req.params.username, req.me);
  const tab = req.query.tab || 'posts', cursor = Number(req.query.cursor) || Number.MAX_SAFE_INTEGER;
  if (tab === 'replies') {
    const items = await db.q(`SELECT c.id, c.body, c.created_at createdAt, c.post_id postId ${postFrom} JOIN comments c ON c.post_id=p.id
      WHERE c.user_id=:uid AND c.removed_at IS NULL AND c.id<:cursor AND ${postVisible}
      AND NOT EXISTS (SELECT 1 FROM restrictions rs WHERE rs.user_id=p.user_id AND rs.target_id=c.user_id AND :me NOT IN (p.user_id,c.user_id))
      ORDER BY c.id DESC LIMIT 15`, { uid: row.id, me: req.me, cursor });
    return res.json({ replies: items, next: items.length === 15 ? items.at(-1).id : null });
  }
  const filter = { posts: 'p.repost_of_id IS NULL', media: 'EXISTS (SELECT 1 FROM post_media m WHERE m.post_id=p.id)', reposts: 'p.repost_of_id IS NOT NULL' }[tab] || 'p.repost_of_id IS NULL';
  const rows = await db.q(`SELECT p.id ${postFrom} WHERE p.user_id=:uid AND p.id<:cursor AND ${filter} AND ${postVisible} ORDER BY p.id DESC LIMIT 10`, { uid: row.id, me: req.me, cursor });
  let ids = rows.map(r => r.id);
  if (tab === 'posts') {
    const pin = await db.one(`SELECT p.id ${postFrom} WHERE pr.pinned_post_id=p.id AND p.user_id=:uid AND ${postVisible}`, { uid: row.id, me: req.me });
    if (pin) ids = [...(req.query.cursor ? [] : [pin.id]), ...ids.filter(i => i !== pin.id)];
  }
  res.json({ posts: await hydrate(ids, req.me), next: rows.length === 10 ? rows.at(-1).id : null });
};
exports.network = async (req, res) => {
  const row = await U.findByUsername(req.params.username, req.me);
  if (!canViewNetwork(req.me, row, await relationship(req.me, row.id))) fail(403, 'This account is private.');
  const [join, where] = req.params.kind === 'followers' ? ['f.follower_id', 'f.followee_id'] : ['f.followee_id', 'f.follower_id'];
  const offset = whole(req.query.offset);
  const rows = await db.q(`SELECT ${U.cardCols}, EXISTS(SELECT 1 FROM follows x WHERE x.follower_id=:me AND x.followee_id=u.id) isFollowing
    ${U.cardFrom} JOIN follows f ON ${join}=u.id WHERE ${where}=:id AND u.status='active' AND ${notBlocked('u.id')} ORDER BY f.created_at DESC LIMIT 30 OFFSET :offset`, { id: row.id, me: req.me, offset });
  res.json({ users: rows.map(r => ({ ...U.card(r), following: !!r.isFollowing })), next: rows.length === 30 ? offset + 30 : null });
};

exports.follow = async (req, res) => {
  const row = await U.findByUsername(req.params.username, req.me), me = req.me;
  if (row.id === me) fail(400, 'You cannot follow yourself.');
  if (await U.isBlocked(me, row.id)) fail(403, 'Unblock this account first.');
  if (await U.isFollowing(me, row.id)) return res.json({ state: 'following' });
  if (row.is_private) {
    await db.q('INSERT IGNORE INTO follow_requests (follower_id,followee_id) VALUES (:me,:id)', { me, id: row.id });
    await notify(row.id, me, 'follow_request');
    return res.json({ state: 'requested' });
  }
  await db.q('INSERT IGNORE INTO follows (follower_id,followee_id) VALUES (:me,:id)', { me, id: row.id });
  await notify(row.id, me, 'follow');
  res.json({ state: 'following' });
};
exports.unfollow = async (req, res) => {
  const row = await U.findByUsername(req.params.username, req.me), p = { me: req.me, id: row.id };
  await db.q('DELETE FROM follows WHERE follower_id=:me AND followee_id=:id', p);
  await db.q('DELETE FROM follow_requests WHERE follower_id=:me AND followee_id=:id', p);
  await db.q("DELETE FROM notifications WHERE user_id=:id AND actor_id=:me AND type IN ('follow','follow_request')", p);
  res.json({ state: 'none' });
};
exports.removeFollower = async (req, res) => {
  const row = await U.findByUsername(req.params.username, req.me);
  await db.q('DELETE FROM follows WHERE follower_id=:id AND followee_id=:me', { me: req.me, id: row.id });
  res.json({ ok: true });
};
exports.requests = async (req, res) => {
  const rows = await db.q(`SELECT ${U.cardCols} ${U.cardFrom} JOIN follow_requests r ON r.follower_id=u.id WHERE r.followee_id=:me AND u.status='active' ORDER BY r.created_at DESC LIMIT 100`, { me: req.me });
  res.json({ users: rows.map(U.card) });
};
exports.answerRequest = async (req, res) => {
  const p = { me: req.me, id: req.params.id };
  const accepted = await db.tx(async t => {
    const r = await t.q('DELETE FROM follow_requests WHERE follower_id=:id AND followee_id=:me', p);
    if (!r.affectedRows) fail(404, 'That request no longer exists.');
    if (req.body.accept) await t.q('INSERT IGNORE INTO follows (follower_id,followee_id) VALUES (:id,:me)', p);
    await t.q("DELETE FROM notifications WHERE user_id=:me AND actor_id=:id AND type='follow_request'", p);
    return req.body.accept;
  });
  if (accepted) await notify(p.id, req.me, 'follow_accept');
  res.json({ ok: true });
};

const TABLES = { block: 'blocks', mute: 'mutes', restrict: 'restrictions' };
exports.setRelation = on => async (req, res) => {
  const table = TABLES[req.params.kind] || fail(404, 'Unknown action.');
  const row = await db.one('SELECT id FROM users WHERE username=:u', { u: req.params.username });
  if (!row || row.id === req.me) fail(404, 'That account is not available.');
  const p = { me: req.me, id: row.id };
  await db.tx(async t => {
    if (!on) return t.q(`DELETE FROM ${table} WHERE user_id=:me AND target_id=:id`, p);
    await t.q(`INSERT IGNORE INTO ${table} (user_id,target_id) VALUES (:me,:id)`, p);
    if (table === 'blocks') {
      for (const x of ['follows', 'follow_requests']) await t.q(`DELETE FROM ${x} WHERE (follower_id=:me AND followee_id=:id) OR (follower_id=:id AND followee_id=:me)`, p);
      await t.q('DELETE FROM notifications WHERE (user_id=:me AND actor_id=:id) OR (user_id=:id AND actor_id=:me)', p);
    }
  });
  res.json({ ok: true });
};
exports.relations = async (req, res) => {
  const table = TABLES[req.params.kind] || fail(404, 'Unknown list.');
  const rows = await db.q(`SELECT ${U.cardCols} ${U.cardFrom} JOIN ${table} t ON t.target_id=u.id WHERE t.user_id=:me`, { me: req.me });
  res.json({ users: rows.map(U.card) });
};
exports.suggestions = async (req, res) => {
  const me = req.me;
  const rows = await db.q(`SELECT ${U.cardCols},
      (SELECT COUNT(*) FROM follows a JOIN follows b ON b.follower_id=a.followee_id WHERE a.follower_id=:me AND b.followee_id=u.id) mutuals,
      (SELECT COUNT(*) FROM follows f WHERE f.followee_id=u.id) followers,
      (SELECT COUNT(*) FROM user_profiles mine WHERE mine.user_id=:me AND mine.interests<>'' AND pr.interests<>'' AND CONCAT(',',pr.interests,',') REGEXP CONCAT(',(',REPLACE(mine.interests,',','|'),'),')) shared
    ${U.cardFrom} WHERE u.status='active' AND u.id<>:me AND ${notBlocked('u.id')}
      AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.follower_id=:me AND f.followee_id=u.id)
      AND NOT EXISTS (SELECT 1 FROM follow_requests f WHERE f.follower_id=:me AND f.followee_id=u.id)
      AND NOT EXISTS (SELECT 1 FROM mutes m WHERE m.user_id=:me AND m.target_id=u.id)
      AND NOT EXISTS (SELECT 1 FROM admin_roles ar WHERE ar.user_id=u.id)
    ORDER BY mutuals DESC, shared DESC, followers DESC, u.id DESC LIMIT 8`, { me });
  res.json({ users: rows.map(r => ({ ...U.card(r), reason: r.mutuals ? `Followed by ${r.mutuals} you follow` : r.shared ? 'Shares your interests' : 'New on AJAIRA' })) });
};

exports.updateProfile = async (req, res) => {
  const map = { name: 'display_name', bio: 'bio', website: 'website', location: 'location', private: 'is_private', messagePermission: 'message_permission',
    commentPermission: 'comment_permission', mentionPermission: 'mention_permission', showOnline: 'show_online', onboarded: 'onboarded', interests: 'interests' };
  const set = [], p = { me: req.me };
  for (const [key, col] of Object.entries(map)) {
    if (req.body[key] === undefined) continue;
    let v = req.body[key];
    if (key === 'interests') v = v.map(s => String(s).replace(/[^\p{L}\p{N} ]/gu, '').trim().toLowerCase()).filter(Boolean).slice(0, 12).join(',');
    set.push(`${col}=:${key}`); p[key] = v;
  }
  if (set.length) await db.q(`UPDATE user_profiles SET ${set.join(',')} WHERE user_id=:me`, p);
  // Going public approves everyone who was waiting.
  if (req.body.private === false) {
    await db.q('INSERT IGNORE INTO follows (follower_id,followee_id) SELECT follower_id,followee_id FROM follow_requests WHERE followee_id=:me', p);
    await db.q('DELETE FROM follow_requests WHERE followee_id=:me', p);
  }
  res.json({ ok: true });
};
exports.photo = async (req, res) => {
  const kind = req.params.kind === 'cover' ? 'cover' : 'avatar';
  if (!req.file) fail(400, 'Choose an image first.');
  const saved = await media.store(req.file);
  const old = await db.one(`SELECT ${kind}_id id FROM user_profiles WHERE user_id=:me`, { me: req.me });
  await db.q(`UPDATE user_profiles SET ${kind}_url=:url, ${kind}_id=:pid WHERE user_id=:me`, { url: saved.url, pid: saved.publicId, me: req.me });
  media.remove([old.id]);
  res.json({ url: saved.url });
};
