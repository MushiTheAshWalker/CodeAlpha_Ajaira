const db = require('../config/db');
const { whole } = require('../services/errors');
// Cursor timestamps are epoch milliseconds, so they need their own range check.
const stamp = v => Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) < 4e12;
const { hydrate } = require('../services/posts');
const { postVisible, postFrom } = require('../services/visibility');

const clean = `${postVisible} AND NOT EXISTS (SELECT 1 FROM hidden_posts h WHERE h.user_id=:me AND h.post_id=p.id)
  AND NOT EXISTS (SELECT 1 FROM mutes mu WHERE mu.user_id=:me AND mu.target_id=p.user_id)`;
const engagement = `((SELECT COUNT(*) FROM post_reactions r WHERE r.post_id=p.id AND r.user_id<>p.user_id)
  + 2*(SELECT COUNT(DISTINCT c.user_id) FROM comments c WHERE c.post_id=p.id AND c.user_id<>p.user_id AND c.removed_at IS NULL)
  + 3*(SELECT COUNT(*) FROM reposts rp WHERE rp.post_id=p.id))`;
const publicOnly = "p.visibility='public' AND pr.is_private=0 AND p.repost_of_id IS NULL";
const PAGE = 10;

// Following: strictly chronological, keyset cursor (publish time + id) so nothing duplicates or skips.
exports.following = async (req, res) => {
  const [t, i] = String(req.query.cursor || '').split('_');
  const after = whole(i) && stamp(t) ? { at: new Date(Number(t)), cid: whole(i) } : { at: new Date('9999-01-01'), cid: 0 };
  const rows = await db.q(`SELECT p.id, p.publish_at ${postFrom} WHERE (p.user_id=:me OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id=:me AND f.followee_id=p.user_id))
    AND (p.publish_at<:at OR (p.publish_at=:at AND p.id<:cid)) AND ${clean} ORDER BY p.publish_at DESC, p.id DESC LIMIT ${PAGE}`, { me: req.me, ...after });
  const last = rows.at(-1);
  res.json({ posts: await hydrate(rows.map(r => r.id), req.me), next: rows.length === PAGE ? `${new Date(last.publish_at).getTime()}_${last.id}` : null });
};

// Ranked feeds page by offset over a snapshot time, so new posts cannot shift pages underneath the reader.
async function ranked(req, res, where, score) {
  const [t, o] = String(req.query.cursor || '').split('_');
  const at = new Date(stamp(t) ? Number(t) : Date.now()), offset = whole(o);
  const rows = await db.q(`SELECT p.id ${postFrom} WHERE ${clean} AND p.publish_at<=:at AND ${where} ORDER BY ${score} DESC, p.id DESC LIMIT ${PAGE} OFFSET :offset`, { me: req.me, at, offset });
  res.json({ posts: await hydrate(rows.map(r => r.id), req.me), next: rows.length === PAGE ? `${at.getTime()}_${offset + PAGE}` : null });
}
// Trending = (reactions + 2×commenters + 3×reposts) / (age in hours + 2)^1.5, last 7 days.
exports.trending = (req, res) => ranked(req, res, `${publicOnly} AND p.publish_at > :at - INTERVAL 7 DAY`,
  `(${engagement}+0.1) / POW(TIMESTAMPDIFF(HOUR,p.publish_at,:at)+2, 1.5)`);
// Discover = public posts from people you do not follow: recency + engagement + your hashtag affinity.
exports.discover = (req, res) => ranked(req, res,
  `${publicOnly} AND p.user_id<>:me AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.follower_id=:me AND f.followee_id=p.user_id)`,
  `(LOG(2+${engagement}) * 2
    + COALESCE((SELECT SUM(s.weight) FROM post_hashtags ph JOIN interest_signals s ON s.hashtag_id=ph.hashtag_id AND s.user_id=:me WHERE ph.post_id=p.id),0) / 5
    + 2*EXISTS(SELECT 1 FROM post_hashtags ph JOIN hashtags h ON h.id=ph.hashtag_id JOIN user_profiles mine ON mine.user_id=:me WHERE ph.post_id=p.id AND FIND_IN_SET(h.tag, mine.interests))
    - TIMESTAMPDIFF(HOUR,p.publish_at,:at) / 24)`);
exports.bookmarks = async (req, res) => {
  const offset = whole(req.query.cursor), collection = whole(req.query.collection);
  const rows = await db.q(`SELECT p.id ${postFrom} JOIN bookmarks b ON b.post_id=p.id AND b.user_id=:me
    WHERE ${postVisible} AND (:collection=0 OR EXISTS (SELECT 1 FROM collection_posts cp JOIN bookmark_collections bc ON bc.id=cp.collection_id WHERE cp.post_id=p.id AND bc.id=:collection AND bc.user_id=:me))
    ORDER BY b.created_at DESC, p.id DESC LIMIT ${PAGE} OFFSET :offset`, { me: req.me, collection, offset });
  res.json({ posts: await hydrate(rows.map(r => r.id), req.me), next: rows.length === PAGE ? offset + PAGE : null });
};
exports.clean = clean;
