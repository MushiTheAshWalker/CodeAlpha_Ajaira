const db = require('../config/db');
const { fail } = require('../services/errors');
const { notify } = require('../services/notify');
const { notifyMentions } = require('../services/text');
const { requirePost } = require('../services/posts');
const { notBlocked } = require('../services/visibility');
const U = require('../services/users');

// Restricted accounts' comments are visible only to themselves and the post owner.
const visible = `c.removed_at IS NULL AND u.status='active' AND ${notBlocked('c.user_id')}
  AND (:me IN (c.user_id, :owner) OR NOT EXISTS (SELECT 1 FROM restrictions rs WHERE rs.user_id=:owner AND rs.target_id=c.user_id))`;

async function shape(rows, me, owner) {
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const reactions = await db.q('SELECT comment_id, type, COUNT(*) n, MAX(user_id=:me) mine FROM comment_reactions WHERE comment_id IN (:ids) GROUP BY comment_id, type', { ids, me });
  const authors = await U.cards([...new Set(rows.map(r => r.user_id))]);
  return rows.map(r => {
    const own = reactions.filter(x => x.comment_id === r.id);
    return { id: r.id, postId: r.post_id, parentId: r.parent_id, body: r.body, createdAt: r.created_at, editedAt: r.edited_at, author: authors.get(r.user_id),
      mine: r.user_id === me, canDelete: r.user_id === me || owner === me,
      reactions: Object.fromEntries(own.map(x => [x.type, x.n])), myReaction: own.find(x => x.mine)?.type || null };
  });
}
exports.list = async (req, res) => {
  const post = await requirePost(req.params.id, req.me);
  const rows = await db.q(`SELECT c.* FROM comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=:id AND ${visible} ORDER BY c.id LIMIT 500`, { id: post.id, me: req.me, owner: post.user_id });
  // A reply is shown only if its whole parent chain is visible (rows are in id order, parents first).
  const shown = new Set();
  const thread = rows.filter(r => (!r.parent_id || shown.has(r.parent_id)) && shown.add(r.id));
  res.json({ comments: await shape(thread, req.me, post.user_id) });
};
exports.create = async (req, res) => {
  const post = await requirePost(req.params.id, req.me), me = req.me;
  if (post.user_id !== me) {
    const pref = await db.one('SELECT comment_permission p FROM user_profiles WHERE user_id=:id', { id: post.user_id });
    if (pref.p === 'nobody' || (pref.p === 'followers' && !(await U.isFollowing(me, post.user_id)))) fail(403, 'The author has limited who can comment.');
  }
  let parent = null;
  if (req.body.parentId) {
    parent = await db.one('SELECT id,user_id FROM comments WHERE id=:p AND post_id=:id AND removed_at IS NULL', { p: req.body.parentId, id: post.id });
    if (!parent || await U.isBlocked(me, parent.user_id)) fail(404, 'That comment is no longer available.');
  }
  const r = await db.q('INSERT INTO comments (post_id,user_id,parent_id,body) VALUES (:id,:me,:parent,:body)', { id: post.id, me, parent: parent?.id || null, body: req.body.body });
  const restricted = await db.one('SELECT 1 FROM restrictions WHERE user_id=:o AND target_id=:me', { o: post.user_id, me });
  if (!restricted) {
    if (parent) await notify(parent.user_id, me, 'reply', { postId: post.id, commentId: r.insertId });
    if (!parent || parent.user_id !== post.user_id) await notify(post.user_id, me, 'comment', { postId: post.id, commentId: r.insertId });
    await notifyMentions(me, req.body.body, post.id, r.insertId);
  }
  const rows = await db.q('SELECT * FROM comments WHERE id=:c', { c: r.insertId });
  res.status(201).json((await shape(rows, me, post.user_id))[0]);
};
async function load(req) {
  const c = await db.one('SELECT c.*, p.user_id owner FROM comments c JOIN posts p ON p.id=c.post_id WHERE c.id=:id AND c.removed_at IS NULL', { id: req.params.id });
  if (!c) fail(404, 'That comment is no longer available.');
  await requirePost(c.post_id, req.me);
  return c;
}
exports.update = async (req, res) => {
  const c = await load(req);
  if (c.user_id !== req.me) fail(403, 'You can only edit your own comments.');
  await db.q('UPDATE comments SET body=:body, edited_at=UTC_TIMESTAMP() WHERE id=:id', { body: req.body.body, id: c.id });
  res.json({ ok: true });
};
exports.remove = async (req, res) => {
  const c = await load(req);
  if (c.user_id !== req.me && c.owner !== req.me) fail(403, 'You cannot delete that comment.');
  await db.q('DELETE FROM comments WHERE id=:id', { id: c.id });
  res.json({ ok: true });
};
exports.react = async (req, res) => {
  const c = await load(req), p = { me: req.me, id: c.id, type: req.body.type };
  if (await U.isBlocked(req.me, c.user_id)) fail(404, 'That comment is no longer available.');
  if (req.method === 'DELETE') await db.q('DELETE FROM comment_reactions WHERE user_id=:me AND comment_id=:id', p);
  else {
    await db.q('INSERT INTO comment_reactions (user_id,comment_id,type) VALUES (:me,:id,:type) ON DUPLICATE KEY UPDATE type=:type', p);
    await notify(c.user_id, req.me, 'comment_reaction', { postId: c.post_id, commentId: c.id, text: p.type });
  }
  res.json({ ok: true });
};
