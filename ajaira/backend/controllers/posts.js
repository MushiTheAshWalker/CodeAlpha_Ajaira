const db = require('../config/db');
const media = require('../services/media');
const rt = require('../services/realtime');
const { fail } = require('../services/errors');
const { notify } = require('../services/notify');
const { saveHashtags, notifyMentions } = require('../services/text');
const { requirePost, hydrate, reactionSummary } = require('../services/posts');
const { notBlocked } = require('../services/visibility');
const U = require('../services/users');

const one = async (id, me) => (await hydrate([id], me))[0];
// Interacting with a post teaches "Discover" which hashtags you like.
const signal = (me, postId, weight) => db.q(`INSERT INTO interest_signals (user_id,hashtag_id,weight) SELECT :me, hashtag_id, :weight FROM post_hashtags WHERE post_id=:postId
  ON DUPLICATE KEY UPDATE weight=GREATEST(-20, LEAST(50, weight+:weight))`, { me, postId, weight });

exports.create = async (req, res) => {
  const body = (req.body.body || '').trim(), files = req.files || [];
  const visibility = req.body.visibility || 'public';
  let options = [], alts = [];
  try { options = JSON.parse(req.body.poll || '[]').map(s => String(s).trim()).filter(Boolean); alts = JSON.parse(req.body.alts || '[]'); } catch { fail(422, 'Malformed post data.'); }
  if (!Array.isArray(alts)) fail(422, 'Malformed post data.');
  if (options.length && (options.length < 2 || options.length > 4 || options.some(o => o.length > 80))) fail(422, 'A poll needs 2–4 options of up to 80 characters.');
  if (!body && !files.length && !options.length) fail(422, 'Write something or add a photo first.');
  if (files.length > 4) fail(422, 'You can attach up to 4 files.');
  const publishAt = req.body.publishAt ? new Date(req.body.publishAt) : null;
  if (publishAt && !(publishAt > Date.now() && publishAt < Date.now() + 90 * 864e5)) fail(422, 'Schedule a time within the next 90 days.');
  files.forEach(f => media.check(f, { video: true })); // reject everything before uploading anything
  const stored = [];
  try {
    for (const f of files) stored.push(await media.store(f, { video: true }));
    const id = await db.tx(async t => {
      const r = await t.q('INSERT INTO posts (user_id,body,visibility,publish_at) VALUES (:me,:body,:visibility,COALESCE(:publishAt,UTC_TIMESTAMP()))', { me: req.me, body, visibility, publishAt });
      for (const [i, m] of stored.entries()) await t.q('INSERT INTO post_media (post_id,url,public_id,type,alt,width,height,position) VALUES (:id,:url,:publicId,:type,:alt,:width,:height,:i)', { ...m, id: r.insertId, i, alt: String(alts[i] || '').slice(0, 300) });
      if (options.length) {
        const hours = Math.min(168, Math.max(1, Number(req.body.pollHours) || 24));
        await t.q('INSERT INTO polls (post_id,expires_at) VALUES (:id, COALESCE(:publishAt,UTC_TIMESTAMP()) + INTERVAL :hours HOUR)', { id: r.insertId, hours, publishAt });
        for (const label of options) await t.q('INSERT INTO poll_options (post_id,label) VALUES (:id,:label)', { id: r.insertId, label });
      }
      await saveHashtags(t, r.insertId, body);
      return r.insertId;
    });
    if (!publishAt) await notifyMentions(req.me, body, id);
    res.status(201).json(publishAt ? { scheduled: true, id } : await one(id, req.me));
  } catch (e) { media.remove(stored.map(s => s.publicId)); throw e; }
};
exports.get = async (req, res) => { await requirePost(req.params.id, req.me); res.json(await one(req.params.id, req.me)); };
const own = async (id, me) => (await db.one('SELECT * FROM posts WHERE id=:id AND user_id=:me AND removed_at IS NULL', { id, me })) || fail(404, 'This post is not available.');
exports.update = async (req, res) => {
  const post = await own(req.params.id, req.me);
  const body = req.body.body ?? post.body, visibility = req.body.visibility || post.visibility;
  if (!body && !(await db.one('SELECT 1 FROM post_media WHERE post_id=:id', { id: post.id })) && !post.repost_of_id) fail(422, 'A post cannot be empty.');
  await db.tx(async t => {
    await t.q('UPDATE posts SET body=:body, visibility=:visibility, edited_at=UTC_TIMESTAMP() WHERE id=:id', { body, visibility, id: post.id });
    await saveHashtags(t, post.id, body);
  });
  res.json(await one(post.id, req.me));
};
exports.remove = async (req, res) => {
  const post = await own(req.params.id, req.me);
  const files = await db.q('SELECT public_id FROM post_media WHERE post_id=:id', { id: post.id });
  await db.tx(async t => {
    await t.q("DELETE FROM posts WHERE repost_of_id=:id AND body=''", { id: post.id });
    await t.q('DELETE FROM posts WHERE id=:id', { id: post.id });
    await t.q('UPDATE user_profiles SET pinned_post_id=NULL WHERE pinned_post_id=:id', { id: post.id });
  });
  media.remove(files.map(f => f.public_id));
  res.json({ ok: true });
};
exports.scheduled = async (req, res) => {
  const rows = await db.q('SELECT id, body, publish_at publishAt FROM posts WHERE user_id=:me AND publish_at>UTC_TIMESTAMP() ORDER BY publish_at', { me: req.me });
  res.json({ posts: rows });
};
exports.pin = async (req, res) => {
  const post = await own(req.params.id, req.me);
  await db.q('UPDATE user_profiles SET pinned_post_id=IF(pinned_post_id<=>:id, NULL, :id) WHERE user_id=:me', { id: post.id, me: req.me });
  res.json({ ok: true });
};

async function broadcastReactions(postId) {
  const reactions = await reactionSummary(postId);
  rt.emitPost(postId, 'post:reactions', { postId, reactions });
  return reactions;
}
exports.react = async (req, res) => {
  const post = await requirePost(req.params.id, req.me), type = req.body.type;
  const before = await db.one('SELECT type FROM post_reactions WHERE user_id=:me AND post_id=:id', { me: req.me, id: post.id });
  await db.q('INSERT INTO post_reactions (user_id,post_id,type) VALUES (:me,:id,:type) ON DUPLICATE KEY UPDATE type=:type', { me: req.me, id: post.id, type });
  if (!before) { await signal(req.me, post.id, 2); await notify(post.user_id, req.me, 'reaction', { postId: post.id, text: type }); }
  res.json({ myReaction: type, reactions: await broadcastReactions(post.id) });
};
exports.unreact = async (req, res) => {
  const post = await requirePost(req.params.id, req.me);
  await db.q('DELETE FROM post_reactions WHERE user_id=:me AND post_id=:id', { me: req.me, id: post.id });
  res.json({ myReaction: null, reactions: await broadcastReactions(post.id) });
};
exports.reactors = async (req, res) => {
  const post = await requirePost(req.params.id, req.me);
  const rows = await db.q(`SELECT ${U.cardCols}, r.type ${U.cardFrom} JOIN post_reactions r ON r.user_id=u.id WHERE r.post_id=:id AND u.status='active' AND ${notBlocked('u.id')} ORDER BY r.created_at DESC LIMIT 100`, { id: post.id, me: req.me });
  res.json({ users: rows.map(r => ({ ...U.card(r), type: r.type })) });
};

exports.repost = async (req, res) => {
  let post = await requirePost(req.params.id, req.me);
  if (post.repost_of_id && !post.body) post = await requirePost(post.repost_of_id, req.me);
  const author = await db.one('SELECT is_private FROM user_profiles WHERE user_id=:id', { id: post.user_id });
  if (post.visibility !== 'public' || author.is_private) fail(403, 'Only public posts can be reposted.');
  const quote = (req.body.quote || '').trim();
  const id = await db.tx(async t => {
    if (await t.one('SELECT 1 FROM reposts WHERE user_id=:me AND post_id=:p', { me: req.me, p: post.id })) fail(409, 'You already reposted this.');
    const r = await t.q('INSERT INTO posts (user_id,body,repost_of_id) VALUES (:me,:quote,:p)', { me: req.me, quote, p: post.id });
    await t.q('INSERT INTO reposts (user_id,post_id,wrapper_post_id) VALUES (:me,:p,:w)', { me: req.me, p: post.id, w: r.insertId });
    await saveHashtags(t, r.insertId, quote);
    return r.insertId;
  });
  await notify(post.user_id, req.me, 'repost', { postId: post.id });
  await signal(req.me, post.id, 3);
  res.status(201).json(await one(id, req.me));
};
exports.unrepost = async (req, res) => {
  const row = await db.one('SELECT wrapper_post_id w FROM reposts WHERE user_id=:me AND post_id=:id', { me: req.me, id: req.params.id });
  if (row) await db.q('DELETE FROM posts WHERE id=:w', row);
  res.json({ ok: true });
};
exports.bookmark = async (req, res) => {
  const post = await requirePost(req.params.id, req.me);
  await db.q('INSERT IGNORE INTO bookmarks (user_id,post_id) VALUES (:me,:id)', { me: req.me, id: post.id });
  await signal(req.me, post.id, 3);
  res.json({ bookmarked: true });
};
exports.unbookmark = async (req, res) => {
  const p = { me: req.me, id: req.params.id };
  await db.q('DELETE FROM bookmarks WHERE user_id=:me AND post_id=:id', p);
  await db.q('DELETE cp FROM collection_posts cp JOIN bookmark_collections c ON c.id=cp.collection_id WHERE c.user_id=:me AND cp.post_id=:id', p);
  res.json({ bookmarked: false });
};
exports.hide = async (req, res) => {
  const post = await requirePost(req.params.id, req.me);
  await db.q('INSERT IGNORE INTO hidden_posts (user_id,post_id) VALUES (:me,:id)', { me: req.me, id: post.id });
  if (req.body.lessLikeThis) await signal(req.me, post.id, -5);
  res.json({ ok: true });
};
exports.unhide = async (req, res) => { await db.q('DELETE FROM hidden_posts WHERE user_id=:me AND post_id=:id', { me: req.me, id: req.params.id }); res.json({ ok: true }); };
exports.moreLikeThis = async (req, res) => { const post = await requirePost(req.params.id, req.me); await signal(req.me, post.id, 5); res.json({ ok: true }); };
exports.vote = async (req, res) => {
  const post = await requirePost(req.params.id, req.me);
  const option = await db.one('SELECT o.id, p.expires_at FROM poll_options o JOIN polls p ON p.post_id=o.post_id WHERE o.id=:o AND o.post_id=:id', { o: req.body.optionId, id: post.id });
  if (!option) fail(404, 'That option does not exist.');
  if (new Date(option.expires_at) < new Date()) fail(403, 'This poll has closed.');
  try { await db.q('INSERT INTO poll_votes (post_id,user_id,option_id) VALUES (:id,:me,:o)', { id: post.id, me: req.me, o: option.id }); }
  catch (e) { if (e.code === 'ER_DUP_ENTRY') fail(409, 'You have already voted.'); throw e; }
  res.json(await one(post.id, req.me));
};
