const db = require('../config/db');
const { fail } = require('./errors');
const rt = require('./realtime');

const card = r => ({ id: r.id, username: r.username, name: r.display_name, avatar: r.avatar_url, verified: !!r.is_verified, private: !!r.is_private, bio: r.bio });
const cardCols = 'u.id, u.username, pr.display_name, pr.avatar_url, pr.is_verified, pr.is_private, pr.bio';
const cardFrom = 'FROM users u JOIN user_profiles pr ON pr.user_id=u.id';

async function cards(ids) {
  if (!ids.length) return new Map();
  const rows = await db.q(`SELECT ${cardCols} ${cardFrom} WHERE u.id IN (:ids)`, { ids });
  return new Map(rows.map(r => [r.id, card(r)]));
}
const isBlocked = async (a, b) => !!(await db.one('SELECT 1 FROM blocks WHERE (user_id=:a AND target_id=:b) OR (user_id=:b AND target_id=:a) LIMIT 1', { a, b }));
const isFollowing = async (a, b) => !!(await db.one('SELECT 1 FROM follows WHERE follower_id=:a AND followee_id=:b', { a, b }));

// Resolve a visible, active account by username. Blocked pairs look like "not found".
async function findByUsername(username, me) {
  const row = await db.one(`SELECT ${cardCols}, u.status ${cardFrom} WHERE u.username=:username`, { username });
  if (!row || row.status !== 'active') fail(404, 'That account is not available.');
  if (me && row.id !== me && await db.one('SELECT 1 FROM blocks WHERE user_id=:o AND target_id=:me', { o: row.id, me })) fail(404, 'That account is not available.');
  return row;
}
async function presence(userId) {
  const r = await db.one('SELECT u.last_seen_at, pr.show_online FROM users u JOIN user_profiles pr ON pr.user_id=u.id WHERE u.id=:userId', { userId });
  if (!r || !r.show_online) return { online: null, lastSeen: null };
  return { online: rt.isOnline(userId), lastSeen: r.last_seen_at };
}
module.exports = { card, cards, cardCols, cardFrom, isBlocked, isFollowing, findByUsername, presence };
