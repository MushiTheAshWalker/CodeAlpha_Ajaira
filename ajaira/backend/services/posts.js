const db = require('../config/db');
const { fail } = require('./errors');
const { postVisible, postFrom, notBlocked } = require('./visibility');
const { cards } = require('./users');

const canSeePost = async (id, me) => !!(await db.one(`SELECT 1 ${postFrom} WHERE p.id=:id AND ${postVisible}`, { id, me }));
async function requirePost(id, me) {
  const post = await db.one(`SELECT p.* ${postFrom} WHERE p.id=:id AND ${postVisible}`, { id, me });
  if (!post) fail(404, 'This post is not available.');
  return post;
}
const groupBy = (rows, key) => rows.reduce((m, r) => (m.get(r[key]) || m.set(r[key], []).get(r[key])).push(r) && m, new Map());

async function reactionSummary(postId) {
  const rows = await db.q('SELECT type, COUNT(*) n FROM post_reactions WHERE post_id=:postId GROUP BY type', { postId });
  return Object.fromEntries(rows.map(r => [r.type, r.n]));
}

// Turns post ids (already authorised by the caller's query) into full payloads with a fixed number of queries.
async function hydrate(ids, me, depth = 0) {
  if (!ids.length) return [];
  const p = { ids, me };
  const rows = await db.q(`SELECT p.*, pr.pinned_post_id FROM posts p JOIN user_profiles pr ON pr.user_id=p.user_id WHERE p.id IN (:ids)`, p);
  const [media, reactions, mine, comments, reposts, saved, reposted, polls, options, votes, authors] = await Promise.all([
    db.q('SELECT * FROM post_media WHERE post_id IN (:ids) ORDER BY position', p),
    db.q('SELECT post_id, type, COUNT(*) n FROM post_reactions WHERE post_id IN (:ids) GROUP BY post_id, type', p),
    db.q('SELECT post_id, type FROM post_reactions WHERE post_id IN (:ids) AND user_id=:me', p),
    db.q(`SELECT c.post_id, COUNT(*) n FROM comments c WHERE c.post_id IN (:ids) AND c.removed_at IS NULL AND ${notBlocked('c.user_id')} GROUP BY c.post_id`, p),
    db.q('SELECT post_id, COUNT(*) n FROM reposts WHERE post_id IN (:ids) GROUP BY post_id', p),
    db.q('SELECT post_id FROM bookmarks WHERE post_id IN (:ids) AND user_id=:me', p),
    db.q('SELECT post_id FROM reposts WHERE post_id IN (:ids) AND user_id=:me', p),
    db.q('SELECT * FROM polls WHERE post_id IN (:ids)', p),
    db.q('SELECT o.*, (SELECT COUNT(*) FROM poll_votes v WHERE v.option_id=o.id) votes FROM poll_options o WHERE o.post_id IN (:ids) ORDER BY o.id', p),
    db.q('SELECT post_id, option_id FROM poll_votes WHERE post_id IN (:ids) AND user_id=:me', p),
    cards([...new Set(rows.map(r => r.user_id))])
  ]);
  const originals = new Map();
  const originalIds = rows.map(r => r.repost_of_id).filter(Boolean);
  if (depth === 0 && originalIds.length) {
    const ok = await db.q(`SELECT p.id ${postFrom} WHERE p.id IN (:originalIds) AND ${postVisible}`, { originalIds, me });
    for (const o of await hydrate(ok.map(r => r.id), me, 1)) originals.set(o.id, o);
  }
  const mediaBy = groupBy(media, 'post_id'), reactBy = groupBy(reactions, 'post_id'), optBy = groupBy(options, 'post_id');
  const first = (list, id, field) => list.find(x => x.post_id === id)?.[field];
  const byId = new Map(rows.map(r => {
    const poll = polls.find(x => x.post_id === r.id);
    const voted = first(votes, r.id, 'option_id') || null;
    const closed = poll && new Date(poll.expires_at) < new Date();
    return [r.id, {
      id: r.id, author: authors.get(r.user_id), body: r.body, visibility: r.visibility, createdAt: r.publish_at, editedAt: r.edited_at,
      mine: r.user_id === me, pinned: r.pinned_post_id === r.id,
      media: (mediaBy.get(r.id) || []).map(m => ({ url: m.url, type: m.type, alt: m.alt, width: m.width, height: m.height })),
      reactions: Object.fromEntries((reactBy.get(r.id) || []).map(x => [x.type, x.n])),
      myReaction: first(mine, r.id, 'type') || null,
      comments: first(comments, r.id, 'n') || 0, reposts: first(reposts, r.id, 'n') || 0,
      bookmarked: saved.some(x => x.post_id === r.id), reposted: reposted.some(x => x.post_id === r.id),
      isRepost: !!r.repost_of_id, original: originals.get(r.repost_of_id) || null,
      poll: poll ? {
        expiresAt: poll.expires_at, closed, voted,
        // Results stay hidden until you vote, the poll closes, or it is yours.
        options: (optBy.get(r.id) || []).map(o => ({ id: o.id, label: o.label, votes: voted || closed || r.user_id === me ? o.votes : null }))
      } : null
    }];
  }));
  return ids.map(id => byId.get(id)).filter(x => x && (depth > 0 || x.body || x.media.length || x.poll || x.original));
}
module.exports = { canSeePost, requirePost, hydrate, reactionSummary };
