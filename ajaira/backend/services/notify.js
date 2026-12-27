const db = require('../config/db');
const rt = require('./realtime');
const { cards, isBlocked } = require('./users');

const TYPES = ['follow', 'follow_request', 'follow_accept', 'reaction', 'comment', 'reply', 'comment_reaction', 'mention', 'repost', 'message', 'system'];

async function notify(userId, actorId, type, { postId = null, commentId = null, text = null } = {}) {
  if (userId === actorId) return;
  if (actorId) {
    if (await isBlocked(userId, actorId)) return;
    if (await db.one('SELECT 1 FROM mutes WHERE user_id=:userId AND target_id=:actorId', { userId, actorId })) return;
  }
  if (type !== 'system' && await db.one('SELECT 1 FROM notification_preferences WHERE user_id=:userId AND type=:type AND enabled=0', { userId, type })) return;
  // One live notification per actor + type + target, so toggling a reaction cannot spam.
  await db.q('DELETE FROM notifications WHERE user_id=:userId AND actor_id=:actorId AND type=:type AND post_id<=>:postId AND comment_id<=>:commentId', { userId, actorId, type, postId, commentId });
  const res = await db.q('INSERT INTO notifications (user_id, actor_id, type, post_id, comment_id, text) VALUES (:userId,:actorId,:type,:postId,:commentId,:text)', { userId, actorId, type, postId, commentId, text });
  const actor = actorId ? (await cards([actorId])).get(actorId) : null;
  rt.emitTo(userId, 'notification', { id: res.insertId, type, postId, commentId, text, actor, createdAt: new Date(), read: false });
}
module.exports = { notify, TYPES };
