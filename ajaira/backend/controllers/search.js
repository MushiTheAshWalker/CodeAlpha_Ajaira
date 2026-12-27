const db = require('../config/db');
const U = require('../services/users');
const { whole } = require('../services/errors');
const { hydrate } = require('../services/posts');
const { postVisible, postFrom, notBlocked } = require('../services/visibility');
const { clean } = require('./feeds');

const like = s => '%' + s.replace(/[\\%_]/g, '\\$&') + '%';
const trendingTags = (me, limit) => db.q(`SELECT h.tag, COUNT(*) uses ${postFrom} JOIN post_hashtags ph ON ph.post_id=p.id JOIN hashtags h ON h.id=ph.hashtag_id
  WHERE ${postVisible} AND p.visibility='public' AND p.publish_at > UTC_TIMESTAMP() - INTERVAL 7 DAY GROUP BY h.id ORDER BY uses DESC, h.tag LIMIT :limit`, { me, limit });
const users = (me, q, limit) => db.q(`SELECT ${U.cardCols} ${U.cardFrom} WHERE u.status='active' AND (u.username LIKE :q OR pr.display_name LIKE :q) AND ${notBlocked('u.id')}
  ORDER BY (u.username LIKE :start) DESC, pr.is_verified DESC, u.username LIMIT :limit`, { me, q: like(q), start: like(q).slice(1), limit });

exports.suggest = async (req, res) => {
  const q = String(req.query.q || '').trim().replace(/^[@#]/, '').slice(0, 50);
  if (!q) return res.json({ users: [], tags: [] });
  const [u, tags] = await Promise.all([users(req.me, q, 6),
    db.q(`SELECT h.tag, COUNT(*) uses ${postFrom} JOIN post_hashtags ph ON ph.post_id=p.id JOIN hashtags h ON h.id=ph.hashtag_id WHERE h.tag LIKE :q AND ${postVisible} GROUP BY h.id ORDER BY uses DESC LIMIT 6`, { me: req.me, q: like(q).slice(1) })]);
  res.json({ users: u.map(U.card), tags });
};
exports.search = async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (!q) return res.json({ users: [], posts: [] });
  if (req.me) await db.q('INSERT INTO search_history (user_id,term) VALUES (:me,:q) ON DUPLICATE KEY UPDATE searched_at=UTC_TIMESTAMP()', { me: req.me, q });
  const posts = await db.q(`SELECT p.id ${postFrom} WHERE ${clean} AND p.body LIKE :q ORDER BY p.publish_at DESC LIMIT 20`, { me: req.me, q: like(q) });
  res.json({ users: (await users(req.me, q.replace(/^[@#]/, ''), 10)).map(U.card), posts: await hydrate(posts.map(r => r.id), req.me) });
};
exports.history = async (req, res) => res.json({ terms: (await db.q('SELECT term FROM search_history WHERE user_id=:me ORDER BY searched_at DESC LIMIT 8', { me: req.me })).map(r => r.term) });
exports.clearHistory = async (req, res) => { await db.q('DELETE FROM search_history WHERE user_id=:me', { me: req.me }); res.json({ ok: true }); };
// Public: also powers the signed-out "Explore AJAIRA" preview and the right-hand panel.
exports.explore = async (req, res) => {
  const me = req.me;
  const popular = await db.q(`SELECT p.id ${postFrom} WHERE ${clean} AND p.visibility='public' AND pr.is_private=0 AND p.repost_of_id IS NULL
    ORDER BY ((SELECT COUNT(*) FROM post_reactions r WHERE r.post_id=p.id)+1) / POW(TIMESTAMPDIFF(HOUR,p.publish_at,UTC_TIMESTAMP())+2, 1.2) DESC, p.id DESC LIMIT 12`, { me });
  const creators = await db.q(`SELECT ${U.cardCols} ${U.cardFrom} WHERE u.status='active' AND pr.is_private=0 AND u.id<>:me AND ${notBlocked('u.id')}
    AND EXISTS (SELECT 1 FROM posts p WHERE p.user_id=u.id AND p.visibility='public' AND p.removed_at IS NULL) ORDER BY u.created_at DESC LIMIT 6`, { me });
  res.json({ tags: await trendingTags(me, 10), posts: await hydrate(popular.map(r => r.id), me), creators: creators.map(U.card) });
};
exports.hashtag = async (req, res) => {
  const tag = req.params.tag.toLowerCase(), offset = whole(req.query.cursor), me = req.me;
  const base = `${postFrom} JOIN post_hashtags ph ON ph.post_id=p.id JOIN hashtags h ON h.id=ph.hashtag_id WHERE h.tag=:tag AND ${postVisible}`;
  const rows = await db.q(`SELECT p.id ${base} ORDER BY p.publish_at DESC LIMIT 10 OFFSET :offset`, { tag, me, offset });
  const total = await db.one(`SELECT COUNT(*) n ${base}`, { tag, me });
  const related = await db.q(`SELECT h2.tag, COUNT(*) uses ${base.replace('WHERE', 'JOIN post_hashtags ph2 ON ph2.post_id=p.id AND ph2.hashtag_id<>h.id JOIN hashtags h2 ON h2.id=ph2.hashtag_id WHERE')} GROUP BY h2.id ORDER BY uses DESC LIMIT 6`, { tag, me });
  res.json({ tag, total: total.n, related, posts: await hydrate(rows.map(r => r.id), me), next: rows.length === 10 ? offset + 10 : null });
};
