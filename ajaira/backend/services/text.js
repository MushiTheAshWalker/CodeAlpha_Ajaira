const db = require('../config/db');
const { notify } = require('./notify');
const { isBlocked, isFollowing } = require('./users');

const hashtags = body => [...new Set([...body.matchAll(/(?:^|\s)#([\p{L}\p{M}\p{N}_]{1,50})/gu)].map(m => m[1].toLowerCase()))].slice(0, 20);
const mentions = body => [...new Set([...body.matchAll(/(?:^|\s)@([a-z0-9_.]{3,24})/gi)].map(m => m[1].toLowerCase().replace(/\.+$/, '')))].slice(0, 15);

async function saveHashtags(t, postId, body) {
  await t.q('DELETE FROM post_hashtags WHERE post_id=:postId', { postId });
  for (const tag of hashtags(body)) {
    await t.q('INSERT IGNORE INTO hashtags (tag) VALUES (:tag)', { tag });
    await t.q('INSERT IGNORE INTO post_hashtags (post_id, hashtag_id) SELECT :postId, id FROM hashtags WHERE tag=:tag', { postId, tag });
  }
}
// Mention only people who allow it AND are allowed to see the post.
async function notifyMentions(authorId, body, postId, commentId = null) {
  const names = mentions(body);
  if (!names.length) return;
  const { canSeePost } = require('./posts');
  const rows = await db.q('SELECT u.id, pr.mention_permission FROM users u JOIN user_profiles pr ON pr.user_id=u.id WHERE u.username IN (:names) AND u.status="active"', { names });
  for (const r of rows) {
    if (r.id === authorId || await isBlocked(authorId, r.id) || !(await canSeePost(postId, r.id))) continue;
    if (r.mention_permission === 'nobody' || (r.mention_permission === 'following' && !(await isFollowing(r.id, authorId)))) continue;
    if (await db.one('SELECT 1 FROM mentions WHERE user_id=:u AND post_id=:p AND comment_id<=>:c', { u: r.id, p: postId, c: commentId })) continue;
    await db.q('INSERT INTO mentions (user_id, post_id, comment_id) VALUES (:u,:p,:c)', { u: r.id, p: postId, c: commentId });
    await notify(r.id, authorId, 'mention', { postId, commentId });
  }
}
module.exports = { hashtags, mentions, saveHashtags, notifyMentions };
